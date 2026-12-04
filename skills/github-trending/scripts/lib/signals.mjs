import { median, percentile, pct } from './stats.mjs';

const DAY = 86400000;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

const emptyDaily = (date) => ({
  date,
  n: 0,
  heatMedian: null,
  picks: [],
  anomalies: [],
  missed: [],
  avoid: [],
  themeDelta: [],
  hasHistory: false,
  historyDays: 0,
});

/** 每个仓库的历史指纹：首次出现、出现过的日期、各日名次。 */
function indexHistory(history) {
  const m = new Map();
  for (const r of history) {
    const e = m.get(r.repo) ?? { first: r.date, dates: new Set(), ranks: new Map() };
    if (r.date < e.first) e.first = r.date;
    e.dates.add(r.date);
    if (r.since === 'daily') e.ranks.set(r.date, r.rank);
    m.set(r.repo, e);
  }
  return m;
}

/**
 * 日报信号。全部来自档案本身，不联网、不调模型——这样每条判断都能被重算和反驳。
 * 没有历史时只返回当期可比的部分（热度中位数、相对体量增速），不编造「变化」。
 */
export function dailySignals({ rows, date, history = [], recentPicks = new Map(), cooldownDays = 3 } = {}) {
  const today = rows.filter((r) => r.date === date && r.since === 'daily');
  if (!today.length) return emptyDaily(date);

  const heats = today.map((r) => r.heat).filter(Number.isFinite);
  const heatMedian = median(heats);
  const heatP95 = percentile(heats, 95);

  const histDaily = history.filter((r) => r.since === 'daily');
  const byRepo = indexHistory(history);
  const prevDates = [...new Set(histDaily.map((r) => r.date))].filter((d) => d < date).sort();
  const prevDate = prevDates.at(-1) ?? null;
  // 中间漏采时，名次差其实是跨了多天的差，不能当「昨天到今天」
  const prevGap = prevDate ? daysBetween(prevDate, date) : null;

  // 语言稀有度：近 30 天该语言出现率
  const langCounts = new Map();
  let langTotal = 0;
  for (const r of histDaily) {
    if (daysBetween(r.date, date) > 30) continue;
    langTotal++;
    const k = r.language || '未知';
    langCounts.set(k, (langCounts.get(k) ?? 0) + 1);
  }

  // 主题基线：近 14 天每日占比的平均
  const themeByDate = new Map();
  for (const r of histDaily) {
    if (daysBetween(r.date, date) > 14) continue;
    if (!themeByDate.has(r.date)) themeByDate.set(r.date, new Map());
    const m = themeByDate.get(r.date);
    m.set(r.category, (m.get(r.category) ?? 0) + 1);
  }
  const themeBaseline = new Map();
  for (const m of themeByDate.values()) {
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    for (const [k, v] of m) themeBaseline.set(k, (themeBaseline.get(k) ?? 0) + pct(v, total));
  }
  for (const [k, v] of themeBaseline) themeBaseline.set(k, v / themeByDate.size);

  const items = today.map((r) => {
    const e = byRepo.get(r.repo);
    // 没有历史时，所有人都是「第一次出现」——那不是信号，是缺基线
    const newEntry = histDaily.length > 0 && !e;
    const streak = (e?.dates.size ?? 0) + 1;
    const prevRank = prevDate ? e?.ranks.get(prevDate) ?? null : null;
    const rankDelta = prevRank == null || prevGap !== 1 ? null : prevRank - r.rank;
    const heatRatio = heatMedian ? +(r.heat / heatMedian).toFixed(2) : null;
    const heatVsStars = r.stars_total ? +((r.heat / r.stars_total) * 100).toFixed(2) : null;
    const lang = r.language || '未知';
    const langShare = langTotal ? pct(langCounts.get(lang) ?? 0, langTotal) : null;
    const rareLanguage = langShare != null && langShare < 5;

    return { ...r, newEntry, streak, prevRank, rankDelta, heatRatio, heatVsStars, langShare, rareLanguage };
  });

  const todayTheme = new Map();
  for (const r of items) todayTheme.set(r.category, (todayTheme.get(r.category) ?? 0) + 1);
  const themeDelta = [...todayTheme.entries()]
    .map(([k, n]) => {
      const share = pct(n, items.length);
      const base = themeBaseline.get(k);
      return { key: k, share, baseline: base == null ? null : Math.round(base * 10) / 10, delta: base == null ? null : Math.round((share - base) * 10) / 10 };
    })
    .sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0));

  // 三件事：三个不同的挖掘角度各取一个，理由跟着条目走，不做加权评分
  const picked = [];
  // 冷却期：近 N 天推荐过的仓库不再重复，除非它带来了新信号（首次上榜/名次跃升）
  const isCooled = (item) => {
    const last = recentPicks.get(item.repo);
    if (!last || daysBetween(last, date) >= cooldownDays) return false;
    return !(item.newEntry || (item.rankDelta ?? 0) >= 3);
  };
  const take = (item, why) => {
    if (!item || picked.some((p) => p.repo === item.repo) || isCooled(item)) return;
    picked.push({ ...item, why });
  };
  const byHeat = [...items].sort((a, b) => (b.heat ?? 0) - (a.heat ?? 0));
  take(byHeat.find((i) => i.newEntry && (i.heatRatio ?? 0) >= 1), 'first-entry');
  take(
    [...items].filter((i) => i.rank > 3 && i.rank <= 10 && i.heatVsStars != null).sort((a, b) => b.heatVsStars - a.heatVsStars)[0],
    'relative-velocity',
  );
  take(
    [...items].filter((i) => i.rankDelta != null && i.rankDelta > 0).sort((a, b) => b.rankDelta - a.rankDelta)[0],
    'rank-riser',
  );
  if (!picked.length) {
    const firstOpen = byHeat.find((i) => !isCooled(i));
    if (firstOpen) picked.push({ ...firstOpen, why: 'hottest' });
  }
  for (const i of byHeat) {
    if (picked.length >= 3) break;
    if ((i.heatRatio ?? 0) >= 1.2) take(i, 'hot');
  }
  if (!picked.length && byHeat[0]) picked.push({ ...byHeat[0], why: 'hottest' });
  const picks = picked.slice(0, 3);

  const anomalies = [];
  if (prevGap && prevGap > 1) {
    anomalies.push({ kind: 'collection-gap', days: prevGap, lastDate: prevDate });
  }
  for (const t of themeDelta.filter((t) => t.delta != null && Math.abs(t.delta) >= 8)) {
    anomalies.push({ kind: 'theme-shift', key: t.key, share: t.share, baseline: t.baseline, delta: t.delta });
  }
  // 已经进了「三件事」的条目不再重复进「反常」——同一个数字说两遍是噪音
  const pickedRepos = new Set(picks.map((p) => p.repo));
  for (const i of items.filter((i) => i.heatRatio >= 2.5 && !pickedRepos.has(i.repo)).sort((a, b) => b.heatRatio - a.heatRatio).slice(0, 3)) {
    anomalies.push({ kind: 'heat-outlier', repo: i.repo, heat: i.heat, heatRatio: i.heatRatio });
  }
  for (const i of items.filter((i) => i.rankDelta != null && i.rankDelta <= -5).sort((a, b) => a.rankDelta - b.rankDelta).slice(0, 3)) {
    anomalies.push({ kind: 'rank-drop', repo: i.repo, rank: i.rank, rankDelta: i.rankDelta });
  }

  // 你可能错过：排名靠后但相对体量增速名列前茅，或小众语言里的高热度
  const velocityRank = items.filter((i) => i.heatVsStars != null).sort((a, b) => b.heatVsStars - a.heatVsStars);
  const topVelocity = new Set(velocityRank.slice(0, Math.max(3, Math.ceil(items.length * 0.25))).map((i) => i.repo));
  const missed = items
    .filter((i) => !picks.some((p) => p.repo === i.repo))
    .filter((i) => (i.rank > 10 && topVelocity.has(i.repo)) || (i.rareLanguage && i.heatRatio >= 1.2))
    .sort((a, b) => (b.heatVsStars ?? 0) - (a.heatVsStars ?? 0))
    .slice(0, 3);

  const avoid = items.filter((i) => i.is_noise).map((i) => ({ repo: i.repo, reason: i.noise_reason }));

  return {
    date,
    n: items.length,
    heatMedian,
    heatP95,
    items,
    picks,
    anomalies,
    missed,
    avoid,
    themeDelta,
    hasHistory: histDaily.length > 0,
    historyDays: new Set(histDaily.map((r) => r.date)).size,
  };
}

/** 周报信号：这周的新面孔撑住了没有，上周的热度退潮到哪。 */
export function weeklySignals({ rows, prevRows = [], history = [] }) {
  const group = (list) => {
    const m = new Map();
    for (const r of list) {
      const e = m.get(r.repo) ?? { days: new Set(), heat: 0, category: r.category, language: r.language };
      e.days.add(r.date);
      e.heat = Math.max(e.heat, r.heat ?? 0);
      m.set(r.repo, e);
    }
    return m;
  };

  const cur = group(rows);
  const prev = group(prevRows);
  // 「新面孔」要对全历史判定：两周前上过、这周回来的，不算新人
  const seenBefore = new Set(history.map((r) => r.repo));
  const hasHistory = history.length > 0;

  const newcomers = hasHistory
    ? [...cur.entries()]
        .filter(([repo]) => !seenBefore.has(repo))
        .map(([repo, e]) => ({ repo, days: e.days.size, heat: e.heat, category: e.category, language: e.language }))
        .sort((a, b) => b.days - a.days || b.heat - a.heat)
    : [];

  const faded = [...prev.entries()]
    .filter(([repo]) => !cur.has(repo))
    .map(([repo, e]) => ({ repo, days: e.days.size, heat: e.heat, category: e.category }))
    .sort((a, b) => b.days - a.days || b.heat - a.heat);

  const stayed = newcomers.filter((n) => n.days >= 3).length;
  return {
    newcomers,
    faded,
    hasHistory,
    newcomerCount: newcomers.length,
    stayed,
    survivalRate: newcomers.length ? pct(stayed, newcomers.length) : null,
  };
}

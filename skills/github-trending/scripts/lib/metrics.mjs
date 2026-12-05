import { median, pct, shareBy, percentile } from './stats.mjs';

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export { daysBetween };

export function isoWeek(dateStr) {
  const thu = (dt) => {
    const t = new Date(dt);
    t.setUTCDate(t.getUTCDate() - ((dt.getUTCDay() + 6) % 7) + 3);
    return t;
  };
  const d = new Date(`${dateStr}T00:00:00Z`);
  const t = thu(d);
  const week1 = thu(new Date(Date.UTC(t.getUTCFullYear(), 0, 4)));
  const week = 1 + Math.round((t - week1) / 604800000);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/**
 * 从窗口内的行算出一组指标。份额按 daily 档；跨档重合按同日出现在 ≥2 档计。
 *
 * 没有 daily 时直接抛错，不拿 weekly/monthly 顶替：那会把「数据缺失」伪装成
 * 「今天就是这样」，读者从报告上看不出数字来自别的档位。缺数据要显式失败。
 */
export function computeStats(rows, { end } = {}) {
  const daily = rows.filter((r) => r.since === 'daily');
  if (!daily.length) {
    throw new Error('computeStats: 没有 daily 行，无法计算指标（不能用 weekly/monthly 顶替）');
  }
  const band = daily;
  const theme = shareBy(band, (r) => r.category);
  const language = shareBy(band, (r) => r.language || '未知');

  const withCreated = band.filter((r) => r.created_at).length;
  const newRepos = band.filter((r) => r.created_at && daysBetween(r.created_at, r.date) <= 90).length;
  const noise = band.filter((r) => r.is_noise).length;
  // 补全覆盖不足时不能给 0%——那会被读成「没有新项目」，把数据缺失伪装成结论
  const newRatioCoverage = pct(withCreated, band.length);
  const newRatio = newRatioCoverage >= 60 ? pct(newRepos, withCreated) : null;

  const datesByRepo = new Map();
  for (const r of band) {
    if (!datesByRepo.has(r.repo)) datesByRepo.set(r.repo, new Set());
    datesByRepo.get(r.repo).add(r.date);
  }
  const persistence = [...datesByRepo.values()].map((s) => s.size);

  const bandSets = new Map();
  for (const r of rows) {
    if (!bandSets.has(r.date)) bandSets.set(r.date, {});
    (bandSets.get(r.date)[r.since] ||= new Set()).add(r.repo);
  }
  let crossBand = 0;
  for (const sets of bandSets.values()) {
    const keys = Object.keys(sets);
    if (keys.length < 2) continue;
    const [first, ...rest] = keys.map((k) => sets[k]);
    for (const repo of first) if (rest.some((s) => s.has(repo))) crossBand++;
  }

  return {
    end,
    n: band.length,
    repos: new Set(band.map((r) => r.repo)).size,
    dates: new Set(band.map((r) => r.date)).size,
    theme,
    language,
    newRatio,
    newRatioCoverage,
    noisePct: pct(noise, band.length),
    persistMedian: median(persistence),
    crossBand,
    heatP90: percentile(band.map((r) => r.heat).filter(Number.isFinite), 90),
  };
}

#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { readRange, listSnapshots, reportsDir } from './lib/store.mjs';
import { isInvokedDirectly } from './lib/invoked.mjs';
import { addDays, pp, bar } from './lib/stats.mjs';
import { computeStats, isoWeek, daysBetween } from './lib/metrics.mjs';
import { dailySignals, weeklySignals } from './lib/signals.mjs';
import { CATEGORY_LABEL, TAXONOMY_VERSION } from './lib/taxonomy.mjs';

const HELP = `用法:
  node analyze.mjs --data <dir> [--window 7d|30d|90d|all|last-week|last-month] [--format daily|weekly|monthly]
                   [--date YYYY-MM-DD] [--out <file>] [--json]`;

function parseArgs(argv) {
  const a = { window: '7d', format: 'weekly', json: false, data: path.resolve(process.cwd(), 'docs/github-trending') };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--data') a.data = path.resolve(argv[++i]);
    else if (k === '--window') a.window = argv[++i];
    else if (k === '--format') a.format = argv[++i];
    else if (k === '--date') a.date = argv[++i];
    else if (k === '--out') a.out = path.resolve(argv[++i]);
    else if (k === '--json') a.json = true;
    else if (k === '--help' || k === '-h') {
      console.log(HELP);
      process.exit(0);
    } else throw new Error(`未知参数: ${k}`);
  }
  return a;
}

const WINDOW_DAYS = { '7d': 7, '30d': 30, '90d': 90, all: null };
const WINDOW_MODES = [...Object.keys(WINDOW_DAYS), 'last-week', 'last-month'];

const themeLabel = (id) => CATEGORY_LABEL[id] ?? id;

const fmtPct = (v) => (v == null ? '—' : `${v}%`);

// 推荐过谁，按日期记一条；冷却期靠它避免日报天天推同一批
const picksHistoryPath = (root) => path.join(reportsDir(root), '.picks-history.jsonl');

function readPicksHistory(file, before) {
  const m = new Map();
  if (!fs.existsSync(file)) return m;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      if (before && rec.date >= before) continue; // 同一天重跑不能把自己算进冷却
      for (const repo of rec.repos ?? []) m.set(repo, rec.date);
    } catch {
      /* 坏行跳过，不阻塞报告 */
    }
  }
  return m;
}

function recordPicks(file, date, repos) {
  const lines = [];
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        if (JSON.parse(line).date !== date) lines.push(line);
      } catch {
        /* 坏行丢弃 */
      }
    }
  }
  lines.push(JSON.stringify({ date, repos }));
  fs.writeFileSync(file, lines.join('\n') + '\n');
}

const taxonomyVersions = (rows) => [...new Set(rows.map((r) => r.taxonomy_version).filter(Boolean))].sort();

function table(headers, rows) {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  return [head, sep, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

function themeTable(cur, prev) {
  const prevMap = new Map((prev?.theme ?? []).map((t) => [t.key, t.pct]));
  const max = Math.max(...cur.theme.map((t) => t.pct), 1);
  const rows = cur.theme.slice(0, 10).map((t) => {
    const p = prevMap.get(t.key);
    const d = p == null ? '—' : `${pp(t.pct, p) > 0 ? '+' : ''}${pp(t.pct, p)}`;
    return [themeLabel(t.key), t.n, `${t.pct}%`, p == null ? '—' : `${p}%`, d, bar(t.pct, max)];
  });
  return table(['主题', 'n', '本期', '上期', 'Δpp', ''], rows);
}

function langTable(cur) {
  const max = Math.max(...cur.language.map((l) => l.pct), 1);
  return table(['语言', 'n', '占比', ''], cur.language.slice(0, 8).map((l) => [l.key, l.n, `${l.pct}%`, bar(l.pct, max)]));
}

function projectMap(rows, limit = 3) {
  const daily = rows.filter((r) => r.since === 'daily');
  const byCat = new Map();
  for (const r of daily) {
    if (!byCat.has(r.category)) byCat.set(r.category, new Map());
    const byRepo = byCat.get(r.category);
    const seen = byRepo.get(r.repo);
    if (!seen) {
      byRepo.set(r.repo, { ...r, days: new Set([r.date]) });
      continue;
    }
    seen.days.add(r.date);
    // 代表行取窗口内 heat 最高的那天；同热度取较新的快照
    if ((r.heat ?? 0) > (seen.heat ?? 0) || ((r.heat ?? 0) === (seen.heat ?? 0) && r.date > seen.date)) {
      const days = seen.days;
      Object.assign(seen, r);
      seen.days = days;
    }
  }
  const out = [];
  for (const [cat, byRepo] of [...byCat.entries()].sort((a, b) => b[1].size - a[1].size)) {
    const top = [...byRepo.values()]
      .sort((a, b) => (b.heat ?? 0) - (a.heat ?? 0) || b.days.size - a.days.size || b.date.localeCompare(a.date))
      .slice(0, limit);
    out.push({ cat, total: byRepo.size, items: top });
  }
  return out;
}

function fmtRepo(r) {
  const heat = r.heat ? `+${r.heat.toLocaleString('en-US')}${r.since === 'weekly' ? '/wk' : r.since === 'monthly' ? '/mo' : '/d'}` : '';
  const stars = r.stars_total ? `${(r.stars_total / 1000).toFixed(1)}k★` : '';
  const days = r.days?.size > 1 ? `在榜 ${r.days.size} 天` : '';
  const meta = [r.language, heat, stars, days].filter(Boolean).join(' · ');
  let desc = r.description || '';
  if (desc.length > 110) desc = desc.slice(0, 110).replace(/[\s,;:-]+\S*$/, '') + '…';
  return `- [${r.repo}](${r.url}) — ${desc}${meta ? `（${meta}）` : ''}`;
}

function windowCoverage(start, end, dates) {
  const windowDays = daysBetween(start, end) + 1;
  const coveredDays = Math.max(0, Math.min(dates, windowDays));
  return { coveredDays, windowDays, pct: windowDays ? Math.round((coveredDays / windowDays) * 100) : 0 };
}

/** 把窗口模式解析成实际日期范围；last-week/last-month 取最近一个完整自然周期。 */
export function resolveWindow(mode, end, earliestDate) {
  if (mode === 'all') return { start: earliestDate, end, days: null, prevStart: null, prevEnd: null };
  if (mode === 'last-week') {
    const dow = new Date(`${end}T00:00:00Z`).getUTCDay(); // 0=周日
    const sunday = dow === 0 ? end : addDays(end, -dow);
    return {
      start: addDays(sunday, -6),
      end: sunday,
      days: 7,
      prevStart: addDays(sunday, -13),
      prevEnd: addDays(sunday, -7),
    };
  }
  if (mode === 'last-month') {
    const [year, month] = end.split('-').map(Number);
    const monthStart = `${end.slice(0, 7)}-01`;
    const nextMonthStart = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const monthEnd = addDays(nextMonthStart, -1);
    // 月末当天算“本月完整”，否则取上一个完整月（例如 1 号取去年 12 月）
    const targetEnd = end === monthEnd ? end : addDays(monthStart, -1);
    const start = `${targetEnd.slice(0, 7)}-01`;
    const prevEnd = addDays(start, -1);
    return {
      start,
      end: targetEnd,
      days: daysBetween(start, targetEnd) + 1,
      prevStart: `${prevEnd.slice(0, 7)}-01`,
      prevEnd,
    };
  }
  const days = WINDOW_DAYS[mode];
  return {
    start: addDays(end, -(days - 1)),
    end,
    days,
    prevStart: addDays(end, -(days * 2 - 1)),
    prevEnd: addDays(end, -days),
  };
}

function conclusions(cur, prev, ws, comparable) {
  const out = [];

  // 有基线时，「变了多少」比「最大是谁」更有信息量；但上期样本太小时 Δpp 是噪音
  const prevMap = new Map((comparable ? prev.theme : []).map((t) => [t.key, t.pct]));
  const deltas = comparable
    ? cur.theme.filter((t) => prevMap.has(t.key)).map((t) => ({ ...t, d: pp(t.pct, prevMap.get(t.key)) })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    : [];
  if (deltas.length && Math.abs(deltas[0].d) >= 1) {
    const t = deltas[0];
    out.push(`**${themeLabel(t.key)} 变化最大**：占 ${t.pct}%（n=${t.n}/${cur.n}），较上期 ${t.d > 0 ? '+' : ''}${t.d}pp。`);
  } else if (cur.theme[0]) {
    const t = cur.theme[0];
    const note = !prev ? '（无上期基线）' : !comparable ? '（上期样本太小，不做环比）' : '，与上期基本持平';
    out.push(`**${themeLabel(t.key)} 是最大主题**：占 ${t.pct}%（n=${t.n}/${cur.n}）${note}。`);
  }

  if (prev && ws && ws.survivalRate != null) {
    out.push(`**新面孔存活率 ${ws.survivalRate}%**：本周新上榜 ${ws.newcomerCount} 个，${ws.stayed} 个撑过 3 天。`);
  } else if (cur.newRatio == null) {
    out.push(`**新仓占比无法计算**：本期补全覆盖只有 ${cur.newRatioCoverage}%（低于 60%），先修补全再谈新仓/老仓结构。`);
  } else {
    out.push(`**新仓占比 ${cur.newRatio}%**：上榜项目里 ${cur.newRatio}% 是 90 天内新建的（无上期基线）。`);
  }

  out.push(
    `**持续性与噪音**：${cur.repos} 个仓库上榜，人均 ${(cur.n / Math.max(1, cur.repos)).toFixed(1)} 次，上榜天数中位数 ${cur.persistMedian ?? 0} 天；合集/教程类占 ${cur.noisePct}%。`,
  );
  return out;
}

const clip = (s = '', n = 80) => (s.length <= n ? s : s.slice(0, n).replace(/[\s,;:-]+\S*$/, '') + '…');

function whyText(i) {
  const heat = i.heat?.toLocaleString('en-US');
  switch (i.why) {
    case 'first-entry':
      return `首次上榜，单日 +${heat}`;
    case 'relative-velocity':
      return `排第 ${i.rank}，单日涨星占自身总量 ${i.heatVsStars}%——相对体量的增速当日靠前`;
    case 'rank-riser':
      return `名次从 ${i.prevRank} 升到 ${i.rank}`;
    case 'hottest':
      return `当天最热：+${heat}，是当日中位数的 ${i.heatRatio} 倍`;
    case 'hot':
      return `热度靠前：+${heat}，是当日中位数的 ${i.heatRatio} 倍`;
    default:
      return `+${heat} stars/日`;
  }
}

export function renderDaily({ date, rows, stats, sig }) {
  const today = rows.filter((r) => r.date === date);
  const daily = today.filter((r) => r.since === 'daily');

  const lines = [];
  lines.push(`# GitHub Trending 日报 · ${date}`, '');
  lines.push(
    `> 抓取 ${today[0]?.fetched_at ?? '—'} ｜ daily ${daily.length} 条 ｜ weekly ${today.filter((r) => r.since === 'weekly').length} 条 ｜ monthly ${today.filter((r) => r.since === 'monthly').length} 条 ｜ 主题词表 ${TAXONOMY_VERSION}`,
    '',
  );
  if (!sig.hasHistory) lines.push('> ⚠️ 还没有历史基线：本期只有当期信号（热度、相对体量），「变化」类信号从第 2 天开始出现。', '');
  lines.push('> 口径：daily 是 GitHub 的滚动 24h 榜，`date` 是抓取日，不是自然日统计。', '');

  // 一份日报里同一仓库只出现一次：按段落顺序消费，先到先得
  const shown = new Set();
  const visiblePicks = sig.picks.filter((i) => {
    if (shown.has(i.repo)) return false;
    shown.add(i.repo);
    return true;
  });
  lines.push('## 今天值得看的', '');
  if (!visiblePicks.length) {
    lines.push('- 今日无条目');
  } else {
    visiblePicks.forEach((i, n) => {
      const desc = clip(i.description || '');
      lines.push(`${n + 1}. **[${i.repo}](${i.url})** — ${whyText(i)}${desc ? `。${desc}` : ''}（${i.language ?? '未知'}）`);
    });
  }
  lines.push('');

  const visibleAnomalies = sig.anomalies.filter((a) => {
    if (!a.repo) return true;
    if (shown.has(a.repo)) return false;
    shown.add(a.repo);
    return true;
  });
  lines.push('## 反常', '');
  if (!visibleAnomalies.length) {
    lines.push(sig.anomalies.length ? '- 无（重复条目已在上文出现）' : '- 无（没有偏离基线的条目）');
  }
  for (const a of visibleAnomalies) {
    if (a.kind === 'collection-gap') {
      lines.push(`- ⚠️ 距上次有效采集 ${a.days} 天（${a.lastDate}），名次类信号已停用`);
    } else if (a.kind === 'theme-shift') {
      lines.push(`- 主题「${themeLabel(a.key)}」占 ${a.share}%，近 14 天均值 ${a.baseline}%（${a.delta > 0 ? '+' : ''}${a.delta}pp）`);
    } else if (a.kind === 'heat-outlier') {
      lines.push(`- ${a.repo}：+${a.heat?.toLocaleString('en-US')}，是当日中位数的 ${a.heatRatio} 倍`);
    } else {
      lines.push(`- ${a.repo}：名次掉了 ${Math.abs(a.rankDelta)} 位（现第 ${a.rank}）`);
    }
  }
  lines.push('');

  const visibleMissed = [];
  for (const i of sig.missed) {
    if (shown.has(i.repo)) continue;
    shown.add(i.repo);
    visibleMissed.push(i);
  }
  if (visibleMissed.length) {
    lines.push('## 你可能错过', '');
    for (const i of visibleMissed) {
      const why = i.rareLanguage
        ? `${i.language} 在近 30 天只占 ${i.langShare}%——小众生态里的高热度`
        : '排名掩盖了增速';
      lines.push(`- [${i.repo}](${i.url})（第 ${i.rank} 名，${i.language ?? '未知'}）— 单日涨星占自身总量 ${i.heatVsStars ?? '—'}%，${why}`);
    }
    lines.push('');
  }

  const visibleAvoid = [];
  for (const a of sig.avoid) {
    if (shown.has(a.repo)) continue;
    shown.add(a.repo);
    visibleAvoid.push(a);
  }
  if (visibleAvoid.length) {
    lines.push('## 不建议追', '');
    for (const a of visibleAvoid) {
      lines.push(`- ${a.repo}：${a.reason === 'awesome-list' ? '合集/清单类' : '教程/路线图类'}`);
    }
    lines.push('');
  }

  lines.push('## 数据', '');
  lines.push(`- 样本：\`${date}.{daily,weekly,monthly}.jsonl\` 共 ${today.length} 条；当日热度中位数 ${sig.heatMedian ?? '—'}，P95 ${sig.heatP95 ?? '—'}`);
  const otherDay = stats.theme.find((t) => t.key === 'other');
  lines.push(`- 未分类（other）占比 ${otherDay?.pct ?? 0}%${otherDay && otherDay.pct > 15 ? ' ⚠️ 超过 15%，词表可能跟不上榜单' : ''}`);
  lines.push('- 信号：首次上榜 / 名次变化 / 热度倍数 / 相对体量增速 / 连续在榜 / 小众语言');
  lines.push(`- 重算：\`node analyze.mjs --data <dir> --format daily --date ${date} --json\``);
  return lines.join('\n') + '\n';
}

export function renderPeriodic({ format, end, start, cur, prev, rows, prevRows, history = [], windowLabel }) {
  const coverage = windowCoverage(start, end, cur.dates);
  const title =
    format === 'monthly'
      ? `GitHub 趋势月报 · ${end.slice(0, 7)}${coverage.pct < 50 ? '（数据不足，仅快照）' : ''}`
      : `GitHub 趋势周报 · ${isoWeek(end)}`;
  const lines = [];
  lines.push(`# ${title}`, '');
  lines.push(
    `> 窗口 ${start} ~ ${end} ｜ 数据覆盖 ${coverage.coveredDays}/${coverage.windowDays} 天（${coverage.pct}%）｜ 样本 ${cur.n} 条（${cur.repos} 个仓库 / ${cur.dates} 天）｜ 主题词表 ${TAXONOMY_VERSION}`,
    '',
  );
  if (cur.dates < 3) lines.push(`> ⚠️ 窗口内只有 ${cur.dates} 天样本，趋势结论不可用，本报告只作当期快照。`, '');
  else if (coverage.pct < 50) lines.push(`> ⚠️ 数据覆盖不足（${coverage.pct}%），趋势结论不可用，本报告只作当期快照。`, '');
  const versions = taxonomyVersions(rows);
  if (versions.length > 1) lines.push(`> ⚠️ 窗口内混用了主题词表 ${versions.join(' / ')}，份额与环比不可比。`, '');

  // 时间序列口径统一用 daily 档；weekly/monthly 档只用于 crossBand（computeStats 内）和证据留存
  const dailyRows = rows.filter((r) => r.since === 'daily');
  const dailyPrevRows = prevRows.filter((r) => r.since === 'daily');
  const dailyHistory = history.filter((r) => r.since === 'daily');
  const ws = weeklySignals({ rows: dailyRows, prevRows: dailyPrevRows, history: dailyHistory });
  // 上期少于 20 条或不足 2 天时，百分比对比没有统计意义
  const comparable = Boolean(prev && prev.n >= 20 && prev.dates >= 2);

  lines.push('## 三条结论', '');
  conclusions(cur, prev, ws, comparable).forEach((c, i) => lines.push(`${i + 1}. ${c}`));
  lines.push('');

  lines.push('## 主题份额', '');
  lines.push(themeTable(cur, comparable ? prev : null), '');

  lines.push('## 语言', '');
  lines.push(langTable(cur), '');

  lines.push('## 生命周期', '');
  lines.push(
    table(
      ['指标', '本期', '上期'],
      [
        ['新仓占比（<90 天）', fmtPct(cur.newRatio), prev ? fmtPct(prev.newRatio) : '—'],
        ['上榜天数中位数', `${cur.persistMedian ?? 0} 天`, prev ? `${prev.persistMedian ?? 0} 天` : '—'],
        ['跨档重合仓库数', cur.crossBand, prev ? prev.crossBand : '—'],
        ['噪音占比', `${cur.noisePct}%`, prev ? `${prev.noisePct}%` : '—'],
        ['平均上榜次数', (cur.n / Math.max(1, cur.repos)).toFixed(1), prev ? (prev.n / Math.max(1, prev.repos)).toFixed(1) : '—'],
      ],
    ),
    '',
  );

  lines.push('## 新面孔与退潮', '');
  if (!prev) {
    lines.push('- 无上期基线：先跑满一周，才谈得上新陈代谢。');
  } else if (!ws.hasHistory) {
    lines.push('- 还没有更早的档案，无法判定谁是新面孔；本周只列退潮。');
    for (const n of ws.faded.slice(0, 5)) lines.push(`- 退潮：${n.repo}（上期在榜 ${n.days} 天）`);
  } else {
    lines.push(`- 新上榜 ${ws.newcomerCount} 个，其中 ${ws.stayed} 个撑过 3 天（存活率 ${fmtPct(ws.survivalRate)}）`);
    for (const n of ws.newcomers.slice(0, 5)) lines.push(`- 新面孔：${n.repo}（${n.days} 天，${n.language ?? '未知'}）`);
    for (const n of ws.faded.slice(0, 5)) lines.push(`- 退潮：${n.repo}（上期在榜 ${n.days} 天）`);
  }
  lines.push('');

  lines.push('## 项目地图（按主题 Top3）', '');
  for (const { cat, items } of projectMap(rows, 3)) {
    lines.push(`### ${themeLabel(cat)}`, '');
    for (const r of items) lines.push(fmtRepo(r));
    lines.push('');
  }

  lines.push('## 口径', '');
  lines.push(`- 样本：daily 档 ${cur.n} 条（${cur.repos} 个仓库 / ${cur.dates} 天）；三档合计 ${rows.length} 条`);
  lines.push(`- 份额按 daily 档计算；跨档重合数统计同日出现在 ≥2 档的仓库`);
  const windowFlag = windowLabel ?? (format === 'monthly' ? '30d' : '7d');
  const recomputeDate = windowLabel === 'last-week' || windowLabel === 'last-month' ? ` --date ${end}` : '';
  lines.push(`- 重算：\`node analyze.mjs --data <dir> --window ${windowFlag}${recomputeDate} --format ${format} --json\``);
  const other = cur.theme.find((t) => t.key === 'other');
  lines.push(`- 未分类（other）占比 ${other?.pct ?? 0}%${other && other.pct > 15 ? ' ⚠️ 超过 15%，词表可能跟不上榜单，考虑加类并升版本' : ''}`);
  if (!prev) lines.push('- ⚠️ 本报告无上期基线，环比列不可用');
  return lines.join('\n') + '\n';
}

export function run(args) {
  if (!WINDOW_MODES.includes(args.window)) throw new Error(`--window 只能是 ${WINDOW_MODES.join('|')}`);
  if (!['daily', 'weekly', 'monthly'].includes(args.format)) throw new Error('--format 只能是 daily|weekly|monthly');
  if (args.format === 'daily' && ['last-week', 'last-month'].includes(args.window)) {
    throw new Error('日报不支持 last-week/last-month，请用 7d|30d|90d|all');
  }
  const root = args.data;

  const snaps = listSnapshots(root);
  if (!snaps.length) throw new Error(`没有找到快照：${path.join(root, 'data')}`);

  const lastDate = snaps[snaps.length - 1].date;
  const actualEnd = args.date && args.date < lastDate ? args.date : lastDate;
  const period = resolveWindow(args.window, actualEnd, snaps[0].date);

  const rows = readRange(root, { from: period.start, to: period.end });
  const prevRows = period.prevStart ? readRange(root, { from: period.prevStart, to: period.prevEnd }) : [];
  // 历史 = 目标日之前的所有档案，信号靠它算「变化」；没有它就只能出当期快照
  const history = readRange(root, { to: addDays(actualEnd, -1) });

  // 日报的「今日看点」必须是当天的数，不能被 7 天窗口的聚合污染
  const scoped = args.format === 'daily' ? rows.filter((r) => r.date === actualEnd) : rows;

  // 缺 daily 就停下，不拿 weekly/monthly 顶替——那会把数据缺失伪装成当日结论。
  // 两种缺法要分开说，因为要补的日子不同。
  if (args.format === 'daily' && !scoped.some((r) => r.since === 'daily')) {
    throw new Error(`${actualEnd} 没有 daily 快照，无法生成日报（只有 weekly/monthly 不能顶替）`);
  }
  if (args.format !== 'daily' && !rows.some((r) => r.since === 'daily')) {
    throw new Error(`窗口 ${period.start} ~ ${period.end} 没有 daily 样本，无法生成${args.format === 'weekly' ? '周报' : '月报'}`);
  }

  const cur = computeStats(scoped, { end: period.end });
  const prev = prevRows.length ? computeStats(prevRows, { end: period.prevEnd }) : null;

  let report;
  let name;
  let sig = null;
  if (args.format === 'daily') {
    sig = dailySignals({ rows, date: actualEnd, history, recentPicks: readPicksHistory(picksHistoryPath(root), actualEnd) });
    report = renderDaily({ date: actualEnd, rows, stats: cur, sig });
    name = `${actualEnd}-daily.md`;
  } else {
    const preWindowHistory = readRange(root, { to: addDays(period.start, -1) });
    report = renderPeriodic({
      format: args.format,
      end: period.end,
      start: period.start,
      cur,
      prev,
      rows,
      prevRows,
      history: preWindowHistory,
      windowLabel: args.window,
    });
    name = args.format === 'monthly' ? `${period.end.slice(0, 7)}-monthly.md` : `${isoWeek(period.end)}-weekly.md`;
  }

  const out = args.out ?? path.join(reportsDir(root), name);
  let wrote = false;
  if (!args.json) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, report, 'utf8');
    if (sig) recordPicks(picksHistoryPath(root), actualEnd, sig.picks.map((p) => p.repo));
    wrote = true;
  }

  if (args.json) {
    const coverage = args.format === 'daily' ? null : windowCoverage(period.start, period.end, cur.dates);
    console.log(
      JSON.stringify(
        {
          format: args.format,
          window: { start: period.start, end: period.end, days: period.days, mode: args.window, dataThrough: actualEnd, coverage },
          current: { ...cur, theme: cur.theme, language: cur.language },
          signals: sig
            ? {
                hasHistory: sig.hasHistory,
                historyDays: sig.historyDays,
                heatMedian: sig.heatMedian,
                picks: sig.picks.map((p) => ({ repo: p.repo, why: p.why })),
                anomalies: sig.anomalies,
                missed: sig.missed.map((m) => ({ repo: m.repo, rank: m.rank, heatVsStars: m.heatVsStars })),
                avoid: sig.avoid,
                themeDelta: sig.themeDelta,
              }
            : null,
          previous: prev ? { newRatio: prev.newRatio, noisePct: prev.noisePct, persistMedian: prev.persistMedian, crossBand: prev.crossBand } : null,
          out: wrote ? out : null,
          wrote,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`wrote ${out}`);
    console.log(`samples ${cur.n} repos ${cur.repos} dates ${cur.dates}${prev ? ' (prev baseline yes)' : ' (no prev baseline)'}`);
  }
  return { out, wrote };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  run(args);
}

try {
  if (isInvokedDirectly(import.meta.url)) main();
} catch (e) {
  console.error(`error: ${e.message}`);
  process.exit(1);
}

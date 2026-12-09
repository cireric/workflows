import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SINCE_VALUES = ['daily', 'weekly', 'monthly'];

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * 数据根目录是本机事实：GITHUB_TRENDING_DATA > config.local.json 的 dataDir > ./docs/github-trending。
 * 相对路径按 cwd 解析，这样一份技能配置能在多个工作区各自落到自己的 docs 下。
 */
export function defaultDataRoot() {
  if (process.env.GITHUB_TRENDING_DATA) return path.resolve(process.env.GITHUB_TRENDING_DATA);
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'config.local.json'), 'utf8'));
    if (cfg.dataDir) return path.resolve(cfg.dataDir);
  } catch {
    /* 没有配置文件是正常情况 */
  }
  return path.resolve(process.cwd(), 'docs/github-trending');
}

export const dataDir = (root) => path.join(root, 'data');
export const reportsDir = (root) => path.join(root, 'reports');

// language 会进文件名，所以必须过白名单：否则 `--language ../../x` 就能写出数据目录。
// GitHub 的语言 slug（c++ / c# / objective-c / visual-basic）都在这个集合里。
// 还要求至少一个字母数字：只由点组成的串会拼出 `2026-12-05.daily...jsonl`，和「省略语言」撞名。
const LANGUAGE_RE = /^[A-Za-z0-9+#._-]+$/;

/** 归一化 --language：空串表示全局榜；不合法直接抛错，不静默降级。 */
export function normalizeLanguage(language = '') {
  if (!language) return '';
  if (!LANGUAGE_RE.test(language) || !/[A-Za-z0-9]/.test(language)) {
    throw new Error(`--language 只接受字母、数字和 + # . _ - ：收到 ${JSON.stringify(language)}`);
  }
  return language.toLowerCase();
}

/**
 * 快照身份 = 日期 + 档位 + 语言。语言必须进文件名：同一天抓全局榜和 javascript 榜
 * 是两份不同的事实，共用 `YYYY-MM-DD.daily.jsonl` 会让后者静默覆盖前者，
 * 而 .daily.jsonl 是时间序列的唯一数据源，被覆盖后主题份额/语言分布全部失真。
 * 全局榜不带后缀，所以既有档案不用迁移。
 */
export const snapshotPath = (root, date, since, language = '') =>
  path.join(dataDir(root), `${date}.${since}${language ? `.${language}` : ''}.jsonl`);

export function writeSnapshot(root, date, since, rows, language = '') {
  const dir = dataDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const target = snapshotPath(root, date, since, language);
  const tmp = `${target}.tmp-${process.pid}`;
  const body = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(tmp, body, 'utf8');
  fs.renameSync(tmp, target);
  return target;
}

export function readSnapshot(root, date, since, language = '') {
  const file = snapshotPath(root, date, since, language);
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) return [];
  return text.split('\n').map((line) => JSON.parse(line));
}

/** 返回 [{ date, since, language, file }]，按日期升序；language 为空串表示全局榜。 */
export function listSnapshots(root) {
  const dir = dataDir(root);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const m = name.match(/^(\d{4}-\d{2}-\d{2})\.(daily|weekly|monthly)(?:\.([A-Za-z0-9+#._-]+))?\.jsonl$/);
    if (m) out.push({ date: m[1], since: m[2], language: m[3] ?? '', file: path.join(dir, name) });
  }
  return out.sort((a, b) =>
    a.date === b.date
      ? a.since === b.since
        ? a.language.localeCompare(b.language)
        : a.since.localeCompare(b.since)
      : a.date.localeCompare(b.date),
  );
}

/**
 * 时间序列只读全局榜：语言榜是采集便利，不是档案口径，混进来会让主题份额失真。
 * 需要全量（人工核查）时传 allLanguages: true。
 */
export function readRange(root, { from, to, since, language = '', allLanguages = false } = {}) {
  const rows = [];
  for (const snap of listSnapshots(root)) {
    if (!allLanguages && snap.language !== language) continue;
    if (since && snap.since !== since) continue;
    if (from && snap.date < from) continue;
    if (to && snap.date > to) continue;
    const text = fs.readFileSync(snap.file, 'utf8').trim();
    if (!text) continue;
    for (const line of text.split('\n')) {
      const row = JSON.parse(line);
      rows.push({ ...row, since: snap.since, date: snap.date, band_language: snap.language });
    }
  }
  return rows;
}

/**
 * 待处理标记：两种语义不同的失败，写法完全一样，所以只有一套机制。
 *   failed —— 抓取/补全失败，重试有意义，下次带着日期补采。
 *   review —— 页面抓取成功但一个条目都没有，脚本分不清「此刻确实空」还是「页面改版」，
 *             重试没有意义，必须请人核对真实页面。
 * 分开记是为了不让重试逻辑把 review 当成网络抖动。
 */
const MARKER_KINDS = ['failed', 'review'];

function assertMarkerKind(kind) {
  if (!MARKER_KINDS.includes(kind)) throw new Error(`未知标记类型: ${kind}`);
}

export function markerPath(root, kind, date, since) {
  assertMarkerKind(kind);
  return path.join(dataDir(root), `.${kind}-${date}-${since}.json`);
}

function writeMarker(root, kind, date, since, payload = {}) {
  const dir = dataDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const file = markerPath(root, kind, date, since);
  fs.writeFileSync(file, JSON.stringify({ date, since, ...payload, at: new Date().toISOString() }, null, 2));
  return file;
}

function clearMarker(root, kind, date, since) {
  const file = markerPath(root, kind, date, since);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

/** 返回 [{ date, since }]，按日期升序。 */
export function pendingMarkers(root, kind) {
  assertMarkerKind(kind);
  const dir = dataDir(root);
  if (!fs.existsSync(dir)) return [];
  const re = new RegExp(`^\\.${kind}-(\\d{4}-\\d{2}-\\d{2})-(daily|weekly|monthly)\\.json$`);
  return fs
    .readdirSync(dir)
    .map((n) => {
      const m = n.match(re);
      return m ? { date: m[1], since: m[2] } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date) || a.since.localeCompare(b.since));
}

export const markFailed = (root, date, since, reason) => writeMarker(root, 'failed', date, since, { reason });
export const clearFailed = (root, date, since) => clearMarker(root, 'failed', date, since);
export const pendingFailures = (root) => pendingMarkers(root, 'failed');

export const markNeedsReview = (root, date, since, payload) => writeMarker(root, 'review', date, since, payload);
export const clearNeedsReview = (root, date, since) => clearMarker(root, 'review', date, since);
export const pendingReviews = (root) => pendingMarkers(root, 'review');

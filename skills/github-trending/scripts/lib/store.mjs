import fs from 'node:fs';
import path from 'node:path';

export const SINCE_VALUES = ['daily', 'weekly', 'monthly'];

export const dataDir = (root) => path.join(root, 'data');
export const reportsDir = (root) => path.join(root, 'reports');
export const snapshotPath = (root, date, since) => path.join(dataDir(root), `${date}.${since}.jsonl`);

export function writeSnapshot(root, date, since, rows) {
  const dir = dataDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const target = snapshotPath(root, date, since);
  const tmp = `${target}.tmp-${process.pid}`;
  const body = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(tmp, body, 'utf8');
  fs.renameSync(tmp, target);
  return target;
}

export function readSnapshot(root, date, since) {
  const file = snapshotPath(root, date, since);
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) return [];
  return text.split('\n').map((line) => JSON.parse(line));
}

/** 返回 [{ date, since, file }]，按日期升序。 */
export function listSnapshots(root) {
  const dir = dataDir(root);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const m = name.match(/^(\d{4}-\d{2}-\d{2})\.(daily|weekly|monthly)\.jsonl$/);
    if (m) out.push({ date: m[1], since: m[2], file: path.join(dir, name) });
  }
  return out.sort((a, b) => (a.date === b.date ? a.since.localeCompare(b.since) : a.date.localeCompare(b.date)));
}

export function readRange(root, { from, to, since } = {}) {
  const rows = [];
  for (const snap of listSnapshots(root)) {
    if (since && snap.since !== since) continue;
    if (from && snap.date < from) continue;
    if (to && snap.date > to) continue;
    const text = fs.readFileSync(snap.file, 'utf8').trim();
    if (!text) continue;
    for (const line of text.split('\n')) {
      const row = JSON.parse(line);
      rows.push({ ...row, since: snap.since, date: snap.date });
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

export function writeMarker(root, kind, date, since, payload = {}) {
  const dir = dataDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const file = markerPath(root, kind, date, since);
  fs.writeFileSync(file, JSON.stringify({ date, since, ...payload, at: new Date().toISOString() }, null, 2));
  return file;
}

export function clearMarker(root, kind, date, since) {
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

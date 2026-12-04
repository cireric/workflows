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

export function failedMarker(root, date, since) {
  return path.join(dataDir(root), `.failed-${date}-${since}.json`);
}

export function markFailed(root, date, since, reason) {
  const dir = dataDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const file = failedMarker(root, date, since);
  fs.writeFileSync(file, JSON.stringify({ date, since, reason, at: new Date().toISOString() }, null, 2));
  return file;
}

export function clearFailed(root, date, since) {
  const file = failedMarker(root, date, since);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

export function pendingFailures(root) {
  const dir = dataDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => n.startsWith('.failed-') && n.endsWith('.json'))
    .map((n) => {
      const m = n.match(/^\.failed-(\d{4}-\d{2}-\d{2})-(daily|weekly|monthly)\.json$/);
      return m ? { date: m[1], since: m[2] } : null;
    })
    .filter(Boolean);
}

// 时区跟机器走，不硬编码：GITHUB_TRENDING_TZ > 系统时区
export const TZ = process.env.GITHUB_TRENDING_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export function localDate(d = new Date(), tz = TZ) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

export const median = (arr) => {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};

export const percentile = (arr, p) => {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  const idx = Math.min(a.length - 1, Math.max(0, Math.round((p / 100) * (a.length - 1))));
  return a[idx];
};

export const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);

/** rows -> [{ key, n, pct }]，按 n 降序 */
export function shareBy(rows, keyFn) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r) ?? 'other';
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([key, n]) => ({ key, n, pct: pct(n, rows.length) }))
    .sort((a, b) => b.n - a.n);
}

export const pp = (cur, prev) => Math.round((cur - prev) * 10) / 10;

export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export const bar = (value, max, width = 12) => {
  if (!max) return '';
  const n = Math.max(1, Math.round((value / max) * width));
  return '█'.repeat(n);
};

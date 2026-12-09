import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../analyze.mjs';
import { writeSnapshot } from '../lib/store.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gt-analyze-'));

const row = (o) => ({
  date: '2026-12-02',
  since: 'daily',
  rank: 1,
  repo: 'a/b',
  url: 'https://github.com/a/b',
  description: 'desc',
  language: 'Go',
  stars_total: 10000,
  forks: 100,
  heat: 100,
  heat_label: 'stars today',
  created_at: '2025-01-01',
  topics: [],
  license: 'MIT',
  open_issues: 1,
  owner_type: 'User',
  taxonomy_version: 'v1',
  category: 'devtool',
  is_noise: false,
  noise_reason: null,
  ...o,
});

/** 档案里某天只有 weekly/monthly、没有 daily（模拟漏采 daily 的那天）。 */
function archiveMissingDailyOn(date = '2026-12-03') {
  const root = tmp();
  writeSnapshot(root, date, 'weekly', [row({ date, since: 'weekly', heat: 80 })]);
  writeSnapshot(root, date, 'monthly', [row({ date, since: 'monthly', heat: 90 })]);
  return root;
}

/** 整份档案一条 daily 都没有（周报/月报要拦的就是这种）。 */
function archiveWithoutAnyDaily() {
  const root = tmp();
  writeSnapshot(root, '2026-12-02', 'weekly', [row({ date: '2026-12-02', since: 'weekly', heat: 80 })]);
  writeSnapshot(root, '2026-12-03', 'weekly', [row({ date: '2026-12-03', since: 'weekly', heat: 80 })]);
  writeSnapshot(root, '2026-12-03', 'monthly', [row({ date: '2026-12-03', since: 'monthly', heat: 90 })]);
  return root;
}

test('日报：当天没有 daily 时拒绝出报告，不拿 weekly/monthly 顶替', () => {
  const root = archiveMissingDailyOn('2026-12-03');
  assert.throws(
    () => run({ data: root, format: 'daily', window: '7d', date: '2026-12-03', json: false }),
    /2026-12-03 没有 daily 快照，无法生成日报/,
  );
  // 拒绝之后不能留下半成品报告，也不能写 picks（否则会污染推荐冷却）
  assert.equal(fs.existsSync(path.join(root, 'reports', '2026-12-03-daily.md')), false);
  assert.equal(fs.existsSync(path.join(root, 'reports', '.picks-history.jsonl')), false);
});

test('周报：窗口内没有 daily 时拒绝出报告', () => {
  const root = archiveWithoutAnyDaily();
  assert.throws(
    () => run({ data: root, format: 'weekly', window: '7d', date: '2026-12-03', json: false }),
    /没有 daily 样本，无法生成周报/,
  );
  assert.equal(fs.existsSync(path.join(root, 'reports')), false);
});

test('月报：同样拒绝，错误信息里写的是月报', () => {
  const root = archiveWithoutAnyDaily();
  assert.throws(
    () => run({ data: root, format: 'monthly', window: '7d', date: '2026-12-03', json: false }),
    /无法生成月报/,
  );
});

test('有 daily 时照常出报告（守卫不能误伤正常路径）', () => {
  const root = tmp();
  writeSnapshot(root, '2026-12-02', 'daily', [row({ date: '2026-12-02', heat: 50 })]);
  writeSnapshot(root, '2026-12-03', 'daily', [row({ date: '2026-12-03', heat: 60, repo: 'c/d' })]);
  const r = run({ data: root, format: 'daily', window: '7d', date: '2026-12-03', json: false });
  assert.equal(r.wrote, true);
  assert.equal(fs.existsSync(path.join(root, 'reports', '2026-12-03-daily.md')), true);
});

test('不传 --date 时按「今天」算，缺当天快照就报错，不回退到档案最新那天', () => {
  // 档案停在 2026-12-02，今天不可能是那天：终点必须取今天，而不是 lastDate
  const root = tmp();
  writeSnapshot(root, '2026-12-02', 'daily', [row({ date: '2026-12-02', heat: 50 })]);
  assert.throws(
    () => run({ data: root, format: 'daily', window: '7d', json: false }),
    /没有 daily 快照，无法生成日报/,
  );
  assert.equal(fs.existsSync(path.join(root, 'reports', '2026-12-02-daily.md')), false);
});

test('元数据有洞时日报写明补全失败条数，无洞时不写', () => {
  const root = tmp();
  writeSnapshot(root, '2026-12-02', 'daily', [
    row({ date: '2026-12-02', heat: 50, enrich_error: 'graphql: boom', stars_total: null, created_at: null }),
    row({ date: '2026-12-02', heat: 60, repo: 'c/d' }),
  ]);
  run({ data: root, format: 'daily', window: '7d', date: '2026-12-02', json: false });
  const md = fs.readFileSync(path.join(root, 'reports', '2026-12-02-daily.md'), 'utf8');
  assert.match(md, /元数据补全失败 1\/2 条/);
  assert.match(md, /repair\.sh/);

  const clean = tmp();
  writeSnapshot(clean, '2026-12-02', 'daily', [row({ date: '2026-12-02', heat: 50 })]);
  run({ data: clean, format: 'daily', window: '7d', date: '2026-12-02', json: false });
  assert.doesNotMatch(fs.readFileSync(path.join(clean, 'reports', '2026-12-02-daily.md'), 'utf8'), /元数据补全失败/);
});

test('computeStats：没有 daily 行时抛错，不回退到其它档位', async () => {
  const { computeStats } = await import('../lib/metrics.mjs');
  assert.throws(
    () => computeStats([row({ since: 'weekly' }), row({ since: 'monthly' })], { end: '2026-12-02' }),
    /没有 daily 行/,
  );
});

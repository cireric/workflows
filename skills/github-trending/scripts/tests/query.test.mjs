import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { queryRows } from '../query.mjs';
import { writeSnapshot } from '../lib/store.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gt-query-'));

const row = (o) => ({
  date: '2026-12-02',
  since: 'daily',
  rank: 1,
  repo: 'a/b',
  url: 'https://github.com/a/b',
  description: 'desc',
  language: 'Go',
  stars_total: 100,
  heat: 10,
  heat_label: 'stars today',
  created_at: '2025-01-01',
  topics: [],
  license: 'MIT',
  taxonomy_version: 'v1',
  category: 'devtool',
  is_noise: false,
  noise_reason: null,
  ...o,
});

const root = tmp();
writeSnapshot(root, '2026-12-02', 'daily', [
  row({ repo: 'alpha/one', rank: 1, language: 'Go', category: 'devtool' }),
  row({ repo: 'beta/two', rank: 2, language: 'Rust', category: 'ai-agent' }),
]);
writeSnapshot(root, '2026-12-03', 'daily', [
  row({ date: '2026-12-03', repo: 'gamma/three', rank: 1, language: 'Go', category: 'infra' }),
]);
writeSnapshot(root, '2026-12-03', 'weekly', [
  row({ date: '2026-12-03', since: 'weekly', repo: 'delta/four', rank: 1, language: 'Go', category: 'infra' }),
]);

test('默认返回全部行，按日期降序、同日按档位再按名次', () => {
  const rows = queryRows(root, {});
  assert.equal(rows.length, 4);
  assert.equal(rows[0].date, '2026-12-03');
  // 同日 daily 在 weekly 之前（按 since 字典序）
  assert.equal(rows[0].since, 'daily');
  assert.equal(rows[1].since, 'weekly');
  assert.equal(rows.at(-1).date, '2026-12-02');
});

test('--repo 是子串匹配且大小写无关', () => {
  assert.equal(queryRows(root, { repo: 'alpha' }).length, 1);
  assert.equal(queryRows(root, { repo: 'ALPHA' }).length, 1);
  // "a/" 出现在每个 owner 尾部（alpha/ beta/ gamma/ delta/），是子串而非前缀匹配
  assert.equal(queryRows(root, { repo: 'a/' }).length, 4);
  assert.equal(queryRows(root, { repo: '/o' }).length, 1);
});

test('--language 是精确匹配（不是子串），未知语言返回空', () => {
  assert.equal(queryRows(root, { language: 'go' }).length, 3);
  assert.equal(queryRows(root, { language: 'g' }).length, 0);
});

test('--category 接受 id 或中文标签', () => {
  assert.equal(queryRows(root, { category: 'ai-agent' }).length, 1);
  assert.equal(queryRows(root, { category: 'ai agent' }).length, 1);
  assert.equal(queryRows(root, { category: '不存在的类' }).length, 0);
});

test('--from / --to 限定日期闭区间', () => {
  assert.equal(queryRows(root, { from: '2026-12-03' }).length, 2);
  assert.equal(queryRows(root, { to: '2026-12-02' }).length, 2);
  assert.equal(queryRows(root, { from: '2026-12-03', to: '2026-12-03' }).length, 2);
});

test('--since 过滤档位；非法值抛错', () => {
  assert.equal(queryRows(root, { since: 'weekly' }).length, 1);
  assert.equal(queryRows(root, { since: 'daily' }).length, 3);
  assert.throws(() => queryRows(root, { since: 'hourly' }), /--since 只能是 daily\|weekly\|monthly/);
});

test('多个条件叠加是与关系', () => {
  const rows = queryRows(root, { language: 'go', from: '2026-12-03', since: 'daily' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].repo, 'gamma/three');
});

test('没有匹配时返回空数组而不是抛错', () => {
  assert.deepEqual(queryRows(root, { repo: 'nonexistent' }), []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repair } from '../repair.mjs';
import { writeSnapshot, readSnapshot } from '../lib/store.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gt-repair-'));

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
  open_issues: 1,
  owner_type: 'User',
  taxonomy_version: 'v1',
  category: 'devtool',
  is_noise: false,
  noise_reason: null,
  ...o,
});

const quiet = { log: { log: () => {}, error: () => {} } };
const meta = (over = {}) => ({ stars_total: 999, created_at: '2024-05-06', topics: ['x'], license: 'Apache-2.0', forks: 7, open_issues: 3, owner_type: 'Org', language_api: 'Rust', ...over });

const archive = (rows) => {
  const root = tmp();
  writeSnapshot(root, '2026-12-02', 'daily', rows);
  return root;
};

test('dry-run：只报数量，不写盘、不调补全', async () => {
  const root = archive([row({ enrich_error: 'boom' })]);
  let called = false;
  const r = await repair({ data: root, dryRun: true }, { enrichFn: async () => { called = true; return new Map(); }, ...quiet });
  assert.deepEqual(r, { scanned: 1, holes: 1, repaired: 0 });
  assert.equal(called, false);
  assert.equal(readSnapshot(root, '2026-12-02', 'daily')[0].enrich_error, 'boom');
});

test('补洞：填上缺失字段并删掉 enrich_error，好行原样不动', async () => {
  const root = archive([
    row({ repo: 'bad/one', enrich_error: 'graphql: x', created_at: null, stars_total: null }),
    row({ repo: 'good/two', rank: 2, stars_total: 100 }),
  ]);
  const r = await repair({ data: root }, {
    enrichFn: async (repos) => new Map(repos.map((x) => [x, meta()])),
    ...quiet,
  });
  assert.deepEqual(r, { scanned: 2, holes: 1, repaired: 1 });

  const rows = readSnapshot(root, '2026-12-02', 'daily');
  const bad = rows.find((x) => x.repo === 'bad/one');
  assert.equal(bad.enrich_error, undefined);
  assert.equal(bad.created_at, '2024-05-06');
  assert.equal(bad.stars_total, 999);
  assert.deepEqual(bad.topics, ['x']);
  // 只补空洞：已有的 license 不覆盖，空的 topics 才填
  assert.equal(bad.license, 'MIT');

  const good = rows.find((x) => x.repo === 'good/two');
  assert.equal(good.stars_total, 100);
  assert.equal(good.created_at, '2025-01-01');
});

test('merge 只填空位：已有的 topics/license/forks 不被远程值覆盖', async () => {
  const root = archive([row({ enrich_error: 'x', created_at: null, topics: ['keep'], license: 'BSD-3-Clause', forks: 42 })]);
  await repair({ data: root }, {
    enrichFn: async (repos) => new Map(repos.map((x) => [x, meta()])),
    ...quiet,
  });
  const r = readSnapshot(root, '2026-12-02', 'daily')[0];
  assert.deepEqual(r.topics, ['keep']);
  assert.equal(r.license, 'BSD-3-Clause');
  assert.equal(r.forks, 42);
  assert.equal(r.created_at, '2024-05-06');
});

test('补全全失败：不写盘，把 holes 报出来', async () => {
  const root = archive([row({ enrich_error: 'x' })]);
  const r = await repair({ data: root }, {
    enrichFn: async (repos) => new Map(repos.map((x) => [x, { error: 'not found or private' }])),
    ...quiet,
  });
  assert.deepEqual(r, { scanned: 1, holes: 1, repaired: 0 });
  assert.equal(readSnapshot(root, '2026-12-02', 'daily')[0].enrich_error, 'x');
});

test('--since / --date 过滤只补匹配的快照', async () => {
  const root = tmp();
  writeSnapshot(root, '2026-12-02', 'daily', [row({ enrich_error: 'x' })]);
  writeSnapshot(root, '2026-12-03', 'daily', [row({ date: '2026-12-03', enrich_error: 'x' })]);

  const seen = [];
  await repair({ data: root, date: '2026-12-02' }, {
    enrichFn: async (repos) => { seen.push(...repos); return new Map(repos.map((x) => [x, meta()])); },
    ...quiet,
  });
  assert.equal(seen.length, 1);
  assert.equal(readSnapshot(root, '2026-12-03', 'daily')[0].enrich_error, 'x');
});

test('没有匹配快照时抛错，不是静默成功', async () => {
  await assert.rejects(() => repair({ data: tmp() }, quiet), /没有匹配的快照/);
});

test('没有洞的档案：零扫描零补全，不写盘', async () => {
  const root = archive([row()]);
  const before = fs.statSync(path.join(root, 'data', '2026-12-02.daily.jsonl')).mtimeMs;
  const r = await repair({ data: root }, { enrichFn: async () => { throw new Error('不该被调用'); }, ...quiet });
  assert.deepEqual(r, { scanned: 1, holes: 0, repaired: 0 });
  assert.equal(fs.statSync(path.join(root, 'data', '2026-12-02.daily.jsonl')).mtimeMs, before);
});

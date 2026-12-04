import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeSnapshot, readSnapshot, listSnapshots, markFailed, pendingFailures, clearFailed } from '../lib/store.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gt-store-'));

test('快照写入/读取往返', () => {
  const root = tmp();
  const rows = [{ rank: 1, repo: 'a/b' }, { rank: 2, repo: 'c/d' }];
  writeSnapshot(root, '2026-12-02', 'daily', rows);
  assert.deepEqual(readSnapshot(root, '2026-12-02', 'daily'), rows);
  assert.equal(readSnapshot(root, '2026-12-02', 'weekly'), null);
});

test('重复写同一天覆盖而不是追加', () => {
  const root = tmp();
  writeSnapshot(root, '2026-12-02', 'daily', [{ rank: 1, repo: 'a/b' }]);
  writeSnapshot(root, '2026-12-02', 'daily', [{ rank: 1, repo: 'x/y' }]);
  assert.equal(readSnapshot(root, '2026-12-02', 'daily').length, 1);
  assert.equal(readSnapshot(root, '2026-12-02', 'daily')[0].repo, 'x/y');
});

test('listSnapshots 按日期升序', () => {
  const root = tmp();
  writeSnapshot(root, '2026-12-02', 'daily', [{ rank: 1, repo: 'a/b' }]);
  writeSnapshot(root, '2026-11-30', 'weekly', [{ rank: 1, repo: 'a/b' }]);
  assert.deepEqual(listSnapshots(root).map((s) => `${s.date}.${s.since}`), ['2026-11-30.weekly', '2026-12-02.daily']);
});

test('失败标记写入与清除', () => {
  const root = tmp();
  markFailed(root, '2026-12-02', 'monthly', 'timeout');
  assert.deepEqual(pendingFailures(root), [{ date: '2026-12-02', since: 'monthly' }]);
  clearFailed(root, '2026-12-02', 'monthly');
  assert.deepEqual(pendingFailures(root), []);
});

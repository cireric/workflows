import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  writeSnapshot,
  readSnapshot,
  listSnapshots,
  markFailed,
  pendingFailures,
  clearFailed,
  markNeedsReview,
  pendingReviews,
  clearNeedsReview,
  markerPath,
  pendingMarkers,
  readRange,
  normalizeLanguage,
  defaultDataRoot,
} from '../lib/store.mjs';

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

test('待核对标记与失败标记分开记，并带页面地址供人复核', () => {
  const root = tmp();
  markFailed(root, '2026-12-02', 'weekly', 'timeout');
  const file = markNeedsReview(root, '2026-12-02', 'daily', {
    page_url: 'https://github.com/trending?since=daily',
    html_bytes: 433200,
    blocks: 0,
  });
  // 两种标记互不覆盖：待核对不是网络失败，重试逻辑不该把它当抖动
  assert.deepEqual(pendingFailures(root), [{ date: '2026-12-02', since: 'weekly' }]);
  assert.deepEqual(pendingReviews(root), [{ date: '2026-12-02', since: 'daily' }]);

  const body = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(body.page_url, 'https://github.com/trending?since=daily');
  assert.equal(body.html_bytes, 433200);
  assert.equal(body.blocks, 0);

  clearNeedsReview(root, '2026-12-02', 'daily');
  assert.deepEqual(pendingReviews(root), []);
  assert.deepEqual(pendingFailures(root), [{ date: '2026-12-02', since: 'weekly' }]);
});

test('未知标记类型直接报错，不会写出无法回收的文件', () => {
  const root = tmp();
  assert.throws(() => markerPath(root, 'typo', '2026-12-02', 'daily'), /未知标记类型/);
  assert.throws(() => pendingMarkers(root, 'typo'), /未知标记类型/);
});

test('同一天同档不同语言是两份快照，互不覆盖', () => {
  const root = tmp();
  writeSnapshot(root, '2026-12-05', 'daily', [{ rank: 1, repo: 'global/one' }]);
  writeSnapshot(root, '2026-12-05', 'daily', [{ rank: 1, repo: 'js/one' }, { rank: 2, repo: 'js/two' }], 'javascript');

  // 全局榜仍是 1 条：语言榜不再顶掉它
  assert.equal(readSnapshot(root, '2026-12-05', 'daily').length, 1);
  assert.equal(readSnapshot(root, '2026-12-05', 'daily')[0].repo, 'global/one');
  assert.equal(readSnapshot(root, '2026-12-05', 'daily', 'javascript').length, 2);

  assert.deepEqual(
    listSnapshots(root).map((s) => `${s.date}.${s.since}${s.language ? `.${s.language}` : ''}`),
    ['2026-12-05.daily', '2026-12-05.daily.javascript'],
  );
});

test('时间序列默认只读全局榜，语言榜不混进来', () => {
  const root = tmp();
  writeSnapshot(root, '2026-12-05', 'daily', [{ rank: 1, repo: 'global/one', heat: 10 }]);
  writeSnapshot(root, '2026-12-05', 'daily', [{ rank: 1, repo: 'js/one', heat: 99 }], 'javascript');

  const globalOnly = readRange(root, {});
  assert.deepEqual(globalOnly.map((r) => r.repo), ['global/one']);
  assert.equal(globalOnly[0].since, 'daily');
  assert.equal(globalOnly[0].band_language, '');

  // 显式要全量时才带上语言榜（人工核查用），并标出它来自哪条榜
  const all = readRange(root, { allLanguages: true });
  assert.equal(all.length, 2);
  assert.deepEqual(all.map((r) => r.band_language).sort(), ['', 'javascript']);
  assert.deepEqual(readRange(root, { language: 'javascript' }).map((r) => r.repo), ['js/one']);
});

test('--language 白名单挡住路径穿越，且归一成小写', () => {
  assert.equal(normalizeLanguage('Python'), 'python');
  assert.equal(normalizeLanguage('c++'), 'c++');
  assert.equal(normalizeLanguage('objective-c'), 'objective-c');
  assert.equal(normalizeLanguage(''), '');
  for (const bad of ['../evil', 'a/b', 'a\\b', 'a b', '..', 'a:b']) {
    assert.throws(() => normalizeLanguage(bad), /--language 只接受/, `应拒绝 ${bad}`);
  }
});

test('数据根目录：环境变量优先，相对路径按 cwd 解析，无配置时回落到 ./docs/github-trending', () => {
  const saved = process.env.GITHUB_TRENDING_DATA;
  try {
    process.env.GITHUB_TRENDING_DATA = path.join(os.tmpdir(), 'gt-abs');
    assert.equal(defaultDataRoot(), path.join(os.tmpdir(), 'gt-abs'));

    // 相对路径跟着 cwd 走，这样同一份技能配置能在多个工作区各自落到自己的 docs 下
    process.env.GITHUB_TRENDING_DATA = 'docs/github-trending';
    assert.equal(defaultDataRoot(), path.resolve(process.cwd(), 'docs/github-trending'));

    delete process.env.GITHUB_TRENDING_DATA;
    assert.equal(defaultDataRoot(), path.resolve(process.cwd(), 'docs/github-trending'));
  } finally {
    if (saved === undefined) delete process.env.GITHUB_TRENDING_DATA;
    else process.env.GITHUB_TRENDING_DATA = saved;
  }
});

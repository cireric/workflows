import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrending, decodeEntities } from '../lib/parse.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(dir, '..', 'fixtures', 'trending-daily-2026-12-02.html'), 'utf8');

test('解析真实页面：条数、首个仓库、字段', () => {
  const rows = parseTrending(html, { since: 'daily' });
  assert.ok(rows.length >= 10, `rows=${rows.length}`);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[0].repo, 'elementalsouls/Claude-BugHunter');
  assert.equal(rows[0].language, 'Python');
  assert.equal(rows[0].stars_total, 31915);
  assert.equal(rows[0].heat, 1587);
  assert.equal(rows[0].heat_label, 'stars today');
  assert.match(rows[0].url, /^https:\/\/github\.com\//);
});

test('rank 连续、repo 格式合法、字段齐全', () => {
  const rows = parseTrending(html, { since: 'daily' });
  rows.forEach((r, i) => {
    assert.equal(r.rank, i + 1);
    assert.match(r.repo, /^[\w.-]+\/[\w.-]+$/);
    assert.ok(r.description.length > 0, `${r.repo} 无描述`);
    assert.ok(Number.isFinite(r.heat), `${r.repo} 无热度`);
  });
});

test('页面结构变化时抛错而不是返回空壳', () => {
  assert.throws(() => parseTrending('<html><body>nothing</body></html>'), /structure likely changed/);
});

test('HTML 实体解码', () => {
  assert.equal(decodeEntities('a &amp; b &#39;c&#39; &lt;d&gt;'), "a & b 'c' <d>");
});

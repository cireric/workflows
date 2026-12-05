import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrending, decodeEntities, EmptyTrendingPage, PartialParse } from '../lib/parse.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(dir, '..', 'fixtures', 'trending-daily-2026-12-02.html'), 'utf8');
const blockCount = (h) => (h.match(/<article class="Box-row/g) ?? []).length;

/** 造一段和线上同构的榜单 HTML；badIndexes 里的条目故意缺 h2，模拟解析器漏读。 */
function syntheticPage(n, { badIndexes = [] } = {}) {
  const rows = Array.from({ length: n }, (_, i) => {
    const repo = `owner/repo-${i + 1}`;
    const head = badIndexes.includes(i) ? '' : `<h2><a href="/${repo}">${repo}</a></h2>`;
    return `<article class="Box-row">
      ${head}
      <p class="col-9 color-fg-muted">desc ${i + 1}</p>
      <span itemprop="programmingLanguage">Python</span>
      <a href="/${repo}/stargazers">1,000</a>
      <a href="/${repo}/forks">100</a>
      <span>${100 + i} stars today</span>
    </article>`;
  });
  return `<html><body><div class="Box">${rows.join('\n')}</div></body></html>`;
}

test('解析真实页面：条数、首个仓库、字段', () => {
  const rows = parseTrending(html, { since: 'daily' });
  assert.equal(rows.length, blockCount(html));
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[0].repo, 'elementalsouls/Claude-BugHunter');
  assert.equal(rows[0].language, 'Python');
  assert.equal(rows[0].stars_total, 31915);
  assert.equal(rows[0].heat, 1587);
  assert.equal(rows[0].heat_label, 'stars today');
  assert.match(rows[0].url, /^https:\/\/github\.com\//);
});

test('条数由页面决定：页面几条就解析几条，不设下限', () => {
  for (const n of [1, 6, 11, 17, 25]) {
    const rows = parseTrending(syntheticPage(n), { since: 'daily' });
    assert.equal(rows.length, n, `页面 ${n} 条`);
    assert.equal(rows.at(-1).rank, n);
  }
  // 真实线上确实出现过 6 条（javascript 榜）与 11 条（全局 daily），都不该被当成结构变化。
  assert.equal(parseTrending(syntheticPage(6), { since: 'daily' }).length, 6);
});

test('解析器漏读时抛错（页面上有 N 条，只认出 M 条）', () => {
  const page = syntheticPage(6, { badIndexes: [2] });
  assert.equal(blockCount(page), 6);
  assert.throws(
    () => parseTrending(page, { since: 'daily' }),
    (e) => e instanceof PartialParse && e.code === 'PARTIAL_PARSE' && e.blocks === 6 && e.parsed === 5,
  );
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

test('页面上一个条目都没有时抛 EmptyTrendingPage（供上层请人核对）', () => {
  assert.throws(
    () => parseTrending('<html><body>nothing</body></html>'),
    (e) => e instanceof EmptyTrendingPage && e.code === 'EMPTY_TRENDING_PAGE' && e.blocks === 0,
  );
});

test('HTML 实体解码', () => {
  assert.equal(decodeEntities('a &amp; b &#39;c&#39; &lt;d&gt;'), "a & b 'c' <d>");
});

test('空页面：带空状态文案时判为「可确认的空榜」，不带的判为「疑似改版」', () => {
  const withText = '<html><body><p>It looks like we don’t have any trending repositories for your choices.</p></body></html>';
  assert.throws(
    () => parseTrending(withText),
    (e) => e instanceof EmptyTrendingPage && e.confirmed === true && /可确认该榜此刻为空/.test(e.message),
  );

  const withoutText = '<html><body><div class="Box"></div></body></html>';
  assert.throws(
    () => parseTrending(withoutText),
    (e) => e instanceof EmptyTrendingPage && e.confirmed === false && /疑似页面改版/.test(e.message),
  );
});

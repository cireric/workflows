import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectOne, main } from '../collect.mjs';
import { EmptyTrendingPage, PartialParse } from '../lib/parse.mjs';
import { writeSnapshot, readSnapshot, markFailed, markNeedsReview, pendingFailures, pendingReviews, snapshotPath } from '../lib/store.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gt-collect-'));

/** 和线上同构的最小页面；badIndexes 里的条目缺 h2，模拟解析器漏读。 */
function page(n, { badIndexes = [] } = {}) {
  const rows = Array.from({ length: n }, (_, i) => {
    const repo = `owner/repo-${i + 1}`;
    const head = badIndexes.includes(i) ? '' : `<h2><a href="/${repo}">${repo}</a></h2>`;
    return `<article class="Box-row">${head}
      <p class="col-9 color-fg-muted">desc ${i + 1}</p>
      <span itemprop="programmingLanguage">Python</span>
      <a href="/${repo}/stargazers">1,000</a>
      <a href="/${repo}/forks">100</a>
      <span>${100 + i} stars today</span>
    </article>`;
  });
  return { html: `<html><body><div class="Box">${rows.join('\n')}</div></body></html>`, ms: 1, attempts: 1 };
}

const fakeFetch = (payload) => async () => payload;
const noEnrich = async (repos) => new Map(repos.map((r) => [r, {}]));

const baseArgs = (out) => ({
  since: 'daily',
  date: '2026-12-05',
  out,
  language: '',
  enrich: false,
  force: true,
  minIntervalMs: 0,
  enrichReposFn: noEnrich,
});

test('采集成功：写快照，并清掉同日同档的 .failed-* 与 .review-*', async () => {
  const out = tmp();
  // 先造出两种待处理标记，验证成功路径会把它们都清掉
  markFailed(out, '2026-12-05', 'daily', 'earlier timeout');
  markNeedsReview(out, '2026-12-05', 'daily', { page_url: 'https://github.com/trending?since=daily' });
  assert.equal(pendingFailures(out).length, 1);
  assert.equal(pendingReviews(out).length, 1);

  const r = await collectOne({ ...baseArgs(out), fetchHtml: fakeFetch(page(11)) });

  assert.equal(r.skipped, undefined);
  assert.equal(r.rows, 11);
  assert.equal(readSnapshot(out, '2026-12-05', 'daily').length, 11);
  assert.deepEqual(pendingFailures(out), [], '成功必须清 .failed-*');
  assert.deepEqual(pendingReviews(out), [], '成功必须清 .review-*');
});

test('页面零条目：抛带 needsReview 的错，不写快照，留 .review 凭据', async () => {
  const out = tmp();
  await assert.rejects(
    () => collectOne({ ...baseArgs(out), fetchHtml: fakeFetch(page(0)) }),
    (e) => {
      assert.ok(e instanceof EmptyTrendingPage);
      assert.ok(e.needsReview, '必须带核对凭据');
      assert.equal(e.needsReview.blocks, 0);
      assert.match(e.needsReview.url, /^https:\/\/github\.com\/trending/);
      assert.ok(Number.isFinite(e.needsReview.htmlBytes));
      return true;
    },
  );
  // 空页面不是「写了一半」：既没有快照，也还没轮到写标记（标记由 main 负责）
  assert.equal(fs.existsSync(snapshotPath(out, '2026-12-05', 'daily')), false);
});

test('解析器漏读：走普通失败，不是 review 路径', async () => {
  const out = tmp();
  await assert.rejects(
    () => collectOne({ ...baseArgs(out), fetchHtml: fakeFetch(page(6, { badIndexes: [2] })) }),
    (e) => e instanceof PartialParse && !e.needsReview,
  );
  assert.equal(fs.existsSync(snapshotPath(out, '2026-12-05', 'daily')), false);
});

test('min-interval 内重跑：跳过，不抓页面', async () => {
  const out = tmp();
  writeSnapshot(out, '2026-12-05', 'daily', [{ rank: 1, repo: 'a/b' }]);
  let called = 0;
  const r = await collectOne({
    ...baseArgs(out),
    force: false,
    minIntervalMs: 6 * 3600 * 1000,
    fetchHtml: async () => {
      called++;
      return page(11);
    },
  });
  assert.equal(r.skipped, true);
  assert.equal(called, 0, '跳过时不该发请求');
});

test('语言榜写独立文件，不覆盖全局快照', async () => {
  const out = tmp();
  await collectOne({ ...baseArgs(out), fetchHtml: fakeFetch(page(11)) });
  await collectOne({ ...baseArgs(out), language: 'javascript', fetchHtml: fakeFetch(page(6)) });

  assert.equal(readSnapshot(out, '2026-12-05', 'daily').length, 11);
  assert.equal(readSnapshot(out, '2026-12-05', 'daily', 'javascript').length, 6);
});

test('覆盖已有快照时留痕，且痕迹里带 language', async () => {
  const out = tmp();
  await collectOne({ ...baseArgs(out), fetchHtml: fakeFetch(page(11)) });
  await collectOne({ ...baseArgs(out), fetchHtml: fakeFetch(page(11)) });

  const log = path.join(out, 'data', '.overwrites.jsonl');
  assert.equal(fs.existsSync(log), true);
  const rec = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').at(-1));
  assert.equal(rec.date, '2026-12-05');
  assert.equal(rec.since, 'daily');
  assert.equal(rec.language, '');
  assert.ok(rec.oldBytes > 0);
});

/** 收集日志，避免测试把输出打到终端。 */
const silentLog = () => {
  const lines = [];
  return {
    lines,
    log: (...a) => lines.push(a.join(' ')),
    error: (...a) => lines.push(a.join(' ')),
  };
};

test('编排：空页面写 .review 凭据并返回退出码 4', async () => {
  const out = tmp();
  const log = silentLog();
  const code = await main(['--out', out, '--date', '2026-12-05', '--since', 'daily', '--no-enrich'], {
    collect: async () => {
      const e = new EmptyTrendingPage({ blocks: 0 });
      e.needsReview = {
        url: 'https://github.com/trending?since=daily',
        htmlBytes: 433200,
        fetchedAt: '2026-12-05T00:00:00.000Z',
        blocks: 0,
      };
      throw e;
    },
    log,
  });

  assert.equal(code, 4, '空页面必须返回 4，而不是 3');
  const marker = path.join(out, 'data', '.review-2026-12-05-daily.json');
  assert.equal(fs.existsSync(marker), true, '必须留下核对凭据');
  const body = JSON.parse(fs.readFileSync(marker, 'utf8'));
  assert.equal(body.page_url, 'https://github.com/trending?since=daily');
  assert.equal(body.html_bytes, 433200);
  assert.equal(body.check.length, 3, '核对清单要写进凭据');
  // 空页面不该被记成普通抓取失败，否则明天会被当网络抖动重试
  assert.equal(fs.existsSync(path.join(out, 'data', '.failed-2026-12-05-daily.json')), false);
  assert.ok(log.lines.some((l) => l.includes('需要人核对真实页面')));
});

test('编排：普通失败写 .failed 并返回退出码 3', async () => {
  const out = tmp();
  const log = silentLog();
  const code = await main(['--out', out, '--date', '2026-12-05', '--since', 'daily', '--no-enrich'], {
    collect: async () => {
      throw new Error('fetch failed after 3 attempts: timeout');
    },
    log,
  });

  assert.equal(code, 3);
  assert.equal(fs.existsSync(path.join(out, 'data', '.failed-2026-12-05-daily.json')), true);
  assert.equal(fs.existsSync(path.join(out, 'data', '.review-2026-12-05-daily.json')), false);
});

test('编排：需要核对优先于普通失败（退出码 4 压过 3）', async () => {
  const out = tmp();
  const log = silentLog();
  const code = await main(['--out', out, '--date', '2026-12-05', '--since', 'all', '--no-enrich'], {
    collect: async ({ since }) => {
      if (since === 'weekly') throw new Error('fetch failed');
      const e = new EmptyTrendingPage({ blocks: 0 });
      e.needsReview = { url: `https://github.com/trending?since=${since}`, htmlBytes: 1, fetchedAt: 'x', blocks: 0 };
      throw e;
    },
    log,
  });

  assert.equal(code, 4, '有需要核对的档位时，退出码必须是 4');
});

test('编排：可确认的空榜把 confirmed_empty 写进凭据并如实转述', async () => {
  const out = tmp();
  const log = silentLog();
  const code = await main(['--out', out, '--date', '2026-12-05', '--since', 'daily', '--no-enrich'], {
    collect: async () => {
      const e = new EmptyTrendingPage({ blocks: 0, confirmed: true });
      e.needsReview = {
        url: 'https://github.com/trending?since=daily&language=zzznope',
        htmlBytes: 431496,
        fetchedAt: '2026-12-05T00:00:00.000Z',
        blocks: 0,
        confirmedEmpty: true,
      };
      throw e;
    },
    log,
  });

  assert.equal(code, 4);
  const body = JSON.parse(fs.readFileSync(path.join(out, 'data', '.review-2026-12-05-daily.json'), 'utf8'));
  assert.equal(body.confirmed_empty, true, '凭据必须标出这是可确认的空榜');
  assert.match(body.reason, /空状态文案/);
  // 可确认的空榜不该让人去猜「是不是解析器坏了」
  assert.ok(log.lines.some((l) => l.includes('可确认该榜此刻为空')));
});

test('编排：疑似改版的空页面保留「需人工核对」的措辞', async () => {
  const out = tmp();
  const log = silentLog();
  await main(['--out', out, '--date', '2026-12-05', '--since', 'daily', '--no-enrich'], {
    collect: async () => {
      const e = new EmptyTrendingPage({ blocks: 0, confirmed: false });
      e.needsReview = {
        url: 'https://github.com/trending?since=daily',
        htmlBytes: 123,
        fetchedAt: 'x',
        blocks: 0,
        confirmedEmpty: false,
      };
      throw e;
    },
    log,
  });

  const body = JSON.parse(fs.readFileSync(path.join(out, 'data', '.review-2026-12-05-daily.json'), 'utf8'));
  assert.equal(body.confirmed_empty, false);
  assert.match(body.reason, /疑似页面改版/);
  assert.ok(log.lines.some((l) => l.includes('需要人核对真实页面')));
});

test('collectOne 把页面空状态判据透传进 needsReview', async () => {
  const out = tmp();
  // 带空状态文案的空页 → confirmedEmpty 必须为 true
  await assert.rejects(
    () =>
      collectOne({
        ...baseArgs(out),
        fetchHtml: async () => ({
          html: '<html><body><p>It looks like we don’t have any trending repositories for your choices.</p></body></html>',
          ms: 1,
          attempts: 1,
        }),
      }),
    (e) => e.needsReview?.confirmedEmpty === true,
  );

  // 没有文案的空页 → 必须为 false（不能因为「都是空页」就一律当成可确认）
  await assert.rejects(
    () =>
      collectOne({
        ...baseArgs(out),
        fetchHtml: async () => ({ html: '<html><body><div class="Box"></div></body></html>', ms: 1, attempts: 1 }),
      }),
    (e) => e.needsReview?.confirmedEmpty === false,
  );
});

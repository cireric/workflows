import test from 'node:test';
import assert from 'node:assert/strict';
import { trendingUrl, fetchTrendingHtml } from '../lib/fetch.mjs';

const BIG = 'x'.repeat(50001);
const noSleep = async () => {};

const res = (status, body) => ({ status, text: async () => body });

test('trendingUrl：all 不带 since，语言作为 query 参数', () => {
  assert.equal(trendingUrl(), 'https://github.com/trending?since=daily');
  assert.equal(trendingUrl({ since: 'all' }), 'https://github.com/trending');
  assert.equal(trendingUrl({ since: 'weekly', language: 'python' }), 'https://github.com/trending?since=weekly&language=python');
});

test('抓取成功：200 且体积像页面才接受，attempts 从 1 起算', async () => {
  const r = await fetchTrendingHtml({ fetchImpl: async () => res(200, BIG), sleepImpl: noSleep });
  assert.equal(r.html.length, BIG.length);
  assert.equal(r.attempts, 1);
  assert.match(r.url, /since=daily/);
});

test('200 但体积过小视为失败（降级页/空壳），不是成功', async () => {
  await assert.rejects(
    () => fetchTrendingHtml({ retries: 2, fetchImpl: async () => res(200, '<html></html>'), sleepImpl: noSleep }),
    /fetch failed after 2 attempts: http 200, 13 bytes/,
  );
});

test('非 200 重试到上限后抛错，错误里带最后一次状态', async () => {
  let calls = 0;
  await assert.rejects(
    () => fetchTrendingHtml({ retries: 3, fetchImpl: async () => { calls++; return res(429, 'rate limited'); }, sleepImpl: noSleep }),
    /fetch failed after 3 attempts: http 429, 12 bytes/,
  );
  assert.equal(calls, 3);
});

test('前两次失败、第三次成功：返回 attempts=3，不提前放弃', async () => {
  let calls = 0;
  const r = await fetchTrendingHtml({
    retries: 3,
    sleepImpl: noSleep,
    fetchImpl: async () => {
      calls++;
      return calls < 3 ? res(503, 'busy') : res(200, BIG);
    },
  });
  assert.equal(r.attempts, 3);
  assert.equal(calls, 3);
});

test('网络异常（fetch 抛错）同样退避重试，消息透传', async () => {
  let calls = 0;
  await assert.rejects(
    () => fetchTrendingHtml({
      retries: 2,
      sleepImpl: noSleep,
      fetchImpl: async () => { calls++; throw new Error('ECONNRESET'); },
    }),
    /fetch failed after 2 attempts: ECONNRESET/,
  );
  assert.equal(calls, 2);
});

test('退避间隔按 2s/6s/18s 递增，最后一次失败后不再等待', async () => {
  const waits = [];
  await assert.rejects(
    () => fetchTrendingHtml({
      retries: 3,
      fetchImpl: async () => res(500, 'err'),
      sleepImpl: async (ms) => { waits.push(ms); },
    }),
  );
  assert.deepEqual(waits, [2000, 6000]);
});

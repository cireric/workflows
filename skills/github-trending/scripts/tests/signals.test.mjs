import test from 'node:test';
import assert from 'node:assert/strict';
import { dailySignals, weeklySignals } from '../lib/signals.mjs';

const row = (o) => ({
  date: '2026-12-02',
  since: 'daily',
  rank: 1,
  repo: 'a/b',
  category: 'devtool',
  language: 'Go',
  heat: 100,
  stars_total: 10000,
  is_noise: false,
  description: '',
  url: 'https://github.com/a/b',
  ...o,
});

test('没有历史时不产出「首次上榜」这类假信号', () => {
  const sig = dailySignals({ rows: [row({ repo: 'a/1' })], date: '2026-12-02', history: [] });
  assert.equal(sig.hasHistory, false);
  assert.equal(sig.picks[0].why, 'hottest');
  assert.equal(sig.items[0].newEntry, false);
});

test('首次上榜只在有历史时成立', () => {
  const history = [row({ date: '2026-12-01', repo: 'a/1' })];
  const rows = [row({ repo: 'a/1', heat: 120 }), row({ repo: 'b/2', heat: 300 })];
  const sig = dailySignals({ rows, date: '2026-12-02', history });
  const b = sig.items.find((i) => i.repo === 'b/2');
  const a = sig.items.find((i) => i.repo === 'a/1');
  assert.equal(b.newEntry, true);
  assert.equal(a.newEntry, false);
});

test('名次变化用前一日的同日档对比', () => {
  const history = [row({ date: '2026-12-01', repo: 'a/1', rank: 5 })];
  const sig = dailySignals({ rows: [row({ repo: 'a/1', rank: 2 })], date: '2026-12-02', history });
  assert.equal(sig.items[0].rankDelta, 3);
  assert.equal(sig.items[0].prevRank, 5);
});

test('热度倍数与相对体量增速', () => {
  const rows = [row({ repo: 'a/1', heat: 400, stars_total: 2000 }), row({ repo: 'b/2', heat: 100, stars_total: 10000 })];
  const sig = dailySignals({ rows, date: '2026-12-02', history: [row({ date: '2026-12-01', repo: 'x/y' })] });
  const a = sig.items.find((i) => i.repo === 'a/1');
  assert.equal(a.heatRatio, 1.6); // 400 / 中位数 250
  assert.equal(a.heatVsStars, 20); // 400/2000 * 100
});

test('排名靠后但相对增速高，进「你可能错过」', () => {
  const rows = [
    row({ repo: 'hot/one', rank: 1, heat: 5000, stars_total: 500000 }),
    row({ repo: 'small/fast', rank: 15, heat: 300, stars_total: 2000 }),
  ];
  const history = [
    row({ date: '2026-12-01', repo: 'hot/one', rank: 1 }),
    row({ date: '2026-12-01', repo: 'small/fast', rank: 14 }),
  ];
  const sig = dailySignals({ rows, date: '2026-12-02', history });
  assert.ok(sig.missed.some((m) => m.repo === 'small/fast'));
});

test('进了「三件事」的条目不再重复进「反常」', () => {
  const rows = [
    row({ repo: 'hot/one', rank: 1, heat: 5000, stars_total: 500000 }),
    row({ repo: 'cold/two', rank: 2, heat: 100, stars_total: 100000 }),
  ];
  const history = [row({ date: '2026-12-01', repo: 'hot/one', rank: 1 }), row({ date: '2026-12-01', repo: 'cold/two', rank: 2 })];
  const sig = dailySignals({ rows, date: '2026-12-02', history });
  assert.ok(sig.picks.some((p) => p.repo === 'hot/one'));
  assert.ok(!sig.anomalies.some((a) => a.repo === 'hot/one'), '不应重复');
});

test('周报区分新面孔与退潮', () => {
  const cur = [row({ date: '2026-12-02', repo: 'new/one' })];
  const prev = [row({ date: '2026-11-30', repo: 'old/one' })];
  const ws = weeklySignals({ rows: cur, prevRows: prev, history: [row({ date: '2026-11-20', repo: 'old/one' })] });
  assert.deepEqual(ws.newcomers.map((n) => n.repo), ['new/one']);
  assert.deepEqual(ws.faded.map((n) => n.repo), ['old/one']);
});

test('两周前上过、这周回来的不算新面孔', () => {
  const cur = [row({ date: '2026-12-02', repo: 'back/again' })];
  const prev = [row({ date: '2026-11-30', repo: 'old/one' })];
  const history = [row({ date: '2026-11-15', repo: 'back/again' })];
  const ws = weeklySignals({ rows: cur, prevRows: prev, history });
  assert.deepEqual(ws.newcomers.map((n) => n.repo), []);
});

test('冷却期内不重复推荐，除非有新信号', () => {
  const rows = [
    row({ repo: 'a/1', rank: 1, heat: 300 }),
    row({ repo: 'b/2', rank: 2, heat: 200 }),
  ];
  const history = [row({ date: '2026-12-01', repo: 'a/1', rank: 1 }), row({ date: '2026-12-01', repo: 'b/2', rank: 2 })];
  const recent = new Map([['a/1', '2026-12-01']]);
  const sig = dailySignals({ rows, date: '2026-12-02', history, recentPicks: recent });
  assert.ok(!sig.picks.some((p) => p.repo === 'a/1'), '冷却期内不应重复');
  assert.ok(sig.picks.some((p) => p.repo === 'b/2'));
});

test('漏采跨缺口时停用名次信号并报警', () => {
  const history = [row({ date: '2026-11-30', repo: 'a/1', rank: 5 })];
  const sig = dailySignals({ rows: [row({ repo: 'a/1', rank: 2 })], date: '2026-12-02', history });
  assert.equal(sig.items[0].rankDelta, null);
  assert.ok(sig.anomalies.some((a) => a.kind === 'collection-gap' && a.days === 2));
});

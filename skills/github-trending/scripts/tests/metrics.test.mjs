import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStats, isoWeek } from '../lib/metrics.mjs';

const row = (o) => ({ date: '2026-12-02', since: 'daily', repo: 'a/b', category: 'devtool', language: 'Go', heat: 10, is_noise: false, created_at: '2020-01-01', ...o });

test('主题份额与样本量', () => {
  const rows = [
    row({ repo: 'a/1', category: 'ai-agent' }),
    row({ repo: 'a/2', category: 'ai-agent' }),
    row({ repo: 'a/3', category: 'devtool' }),
    row({ repo: 'a/4', category: 'devtool' }),
  ];
  const s = computeStats(rows, { end: '2026-12-02' });
  assert.equal(s.n, 4);
  assert.equal(s.theme[0].key, 'ai-agent');
  assert.equal(s.theme[0].pct, 50);
});

test('新仓占比按 90 天判定', () => {
  const rows = [
    row({ repo: 'a/1', created_at: '2026-11-20' }),
    row({ repo: 'a/2', created_at: '2026-01-01' }),
  ];
  assert.equal(computeStats(rows, { end: '2026-12-02' }).newRatio, 50);
});

test('补全覆盖不足时 newRatio 是 null 而不是 0', () => {
  const rows = [
    row({ repo: 'a/1', created_at: null }),
    row({ repo: 'a/2', created_at: null }),
    row({ repo: 'a/3', created_at: '2026-01-01' }),
  ];
  const s = computeStats(rows, { end: '2026-12-02' });
  assert.equal(s.newRatio, null);
  assert.equal(s.newRatioCoverage, 33.3);
});

test('跨档重合只算同日 ≥2 档', () => {
  const rows = [
    row({ repo: 'a/1', since: 'daily' }),
    row({ repo: 'a/1', since: 'weekly' }),
    row({ repo: 'a/2', since: 'daily' }),
  ];
  assert.equal(computeStats(rows, { end: '2026-12-02' }).crossBand, 1);
});

test('上榜持续天数中位数', () => {
  const rows = [
    row({ repo: 'a/1', date: '2026-12-01' }),
    row({ repo: 'a/1', date: '2026-12-02' }),
    row({ repo: 'a/2', date: '2026-12-02' }),
  ];
  assert.equal(computeStats(rows, { end: '2026-12-02' }).persistMedian, 1.5);
});

test('ISO 周计算', () => {
  assert.equal(isoWeek('2026-12-02'), '2026-W49');
  assert.equal(isoWeek('2026-01-01'), '2026-W01');
  assert.equal(isoWeek('2025-12-29'), '2026-W01');
});

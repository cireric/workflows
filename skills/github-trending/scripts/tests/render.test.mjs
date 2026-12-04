import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderDaily, renderPeriodic, resolveWindow, run } from '../analyze.mjs';
import { computeStats } from '../lib/metrics.mjs';
import { dailySignals } from '../lib/signals.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const goldenPath = path.join(dir, 'fixtures', 'daily.golden.md');

const row = (o) => {
  const merged = {
    date: '2026-12-02',
    since: 'daily',
    rank: 1,
    repo: 'a/b',
    description: 'desc',
    language: 'Go',
    stars_total: 10000,
    heat: 100,
    heat_label: 'stars today',
    created_at: '2025-01-01',
    topics: [],
    license: 'MIT',
    open_issues: 1,
    owner_type: 'User',
    taxonomy_version: 'v1',
    category: 'devtool',
    is_noise: false,
    fetched_at: '2026-12-02T01:00:00.000Z',
    ...o,
  };
  merged.url = `https://github.com/${merged.repo}`;
  return merged;
};

const history = [
  row({ date: '2026-12-01', repo: 'a/alpha', rank: 3, heat: 100 }),
  row({ date: '2026-12-01', repo: 'b/beta', rank: 1, heat: 200 }),
];
const today = [
  row({ repo: 'a/alpha', rank: 1, heat: 300, description: 'Alpha tool' }),
  row({ repo: 'b/beta', rank: 2, heat: 250, description: 'Beta tool' }),
  row({ repo: 'c/gamma', rank: 3, heat: 400, description: 'Gamma tool', category: 'ai-agent' }),
];

const renderFixture = () => {
  const sig = dailySignals({ rows: today, date: '2026-12-02', history });
  const stats = computeStats(today, { end: '2026-12-02' });
  return renderDaily({ date: '2026-12-02', rows: today, stats, sig });
};

test('日报渲染与 golden 文件一致（改模板时用 UPDATE_GOLDEN=1 更新）', () => {
  const md = renderFixture();
  if (process.env.UPDATE_GOLDEN === '1' || !fs.existsSync(goldenPath)) {
    fs.mkdirSync(path.dirname(goldenPath), { recursive: true });
    fs.writeFileSync(goldenPath, md);
  }
  assert.equal(md, fs.readFileSync(goldenPath, 'utf8'));
});

test('日报不产出 NaN / undefined', () => {
  const md = renderFixture();
  assert.ok(!/NaN|undefined/.test(md), '渲染结果含 NaN/undefined');
});

test('周报结构完整且无 NaN', () => {
  const cur = computeStats(today, { end: '2026-12-02' });
  const prev = computeStats(history, { end: '2026-12-01' });
  const md = renderPeriodic({
    format: 'weekly',
    end: '2026-12-02',
    start: '2026-11-26',
    cur,
    prev,
    rows: [...history, ...today],
    prevRows: [],
    history: [],
  });
  for (const section of ['## 三条结论', '## 主题份额', '## 语言', '## 生命周期', '## 新面孔与退潮', '## 口径']) {
    assert.ok(md.includes(section), `缺段落 ${section}`);
  }
  assert.ok(!/NaN|undefined/.test(md));
});

const projectMapLinks = (md) => {
  const section = md.split('## 项目地图')[1]?.split('## 口径')[0] ?? '';
  return [...section.matchAll(/\[([^\]]+)\]\(https:\/\/github\.com\//g)].map((m) => m[1]);
};

test('周报项目地图按仓库去重，同一仓库只出现一次', () => {
  const day1 = [
    row({ date: '2026-12-01', repo: 'a/hot', heat: 100, category: 'ai-agent' }),
    row({ date: '2026-12-01', repo: 'b/second', heat: 90, category: 'ai-agent' }),
  ];
  const day2 = [
    row({ date: '2026-12-02', repo: 'a/hot', heat: 200, category: 'ai-agent' }),
    row({ date: '2026-12-02', repo: 'b/second', heat: 80, category: 'ai-agent' }),
    row({ date: '2026-12-02', repo: 'c/third', heat: 70, category: 'ai-agent' }),
  ];
  const rows = [...day1, ...day2];
  const md = renderPeriodic({
    format: 'weekly',
    end: '2026-12-02',
    start: '2026-11-26',
    cur: computeStats(rows, { end: '2026-12-02' }),
    prev: null,
    rows,
    prevRows: [],
    history: [],
  });
  const links = projectMapLinks(md);
  assert.deepEqual(links, ['a/hot', 'b/second', 'c/third']);
  assert.equal(new Set(links).size, links.length, '项目地图出现重复仓库');
});

test('日报同一仓库不跨段落重复', () => {
  const item = row({ repo: 'a/hot', rank: 12, heat: 300, is_noise: true, noise_reason: 'awesome-list' });
  const sig = {
    hasHistory: true,
    heatMedian: 100,
    heatP95: 300,
    picks: [{ ...item, why: 'hot' }],
    anomalies: [{ kind: 'rank-drop', repo: 'a/hot', rank: 12, rankDelta: -11 }],
    missed: [{ ...item, heatVsStars: 30 }],
    avoid: [{ repo: 'a/hot', reason: 'awesome-list' }],
  };
  const md = renderDaily({
    date: '2026-12-02',
    rows: [item],
    stats: computeStats([item], { end: '2026-12-02' }),
    sig,
  });
  const mentions = [...md.matchAll(/(?<![\/\w.-])a\/hot(?![\w.\/-])/g)].length;
  assert.equal(mentions, 1, '同一仓库在日报中出现多次');
});

test('月报覆盖不足时在标题和头部标为快照', () => {
  const rows = [row({ date: '2026-12-02', repo: 'a/one' })];
  const md = renderPeriodic({
    format: 'monthly',
    end: '2026-12-02',
    start: '2026-11-03',
    cur: computeStats(rows, { end: '2026-12-02' }),
    prev: null,
    rows,
    prevRows: [],
    history: [],
  });
  assert.ok(md.includes('（数据不足，仅快照）'), '月报标题未标数据不足');
  assert.ok(md.includes('数据覆盖 1/30 天（3%）'), '月报头部未显示覆盖率');
});

test('last-week 取最近完整 ISO 周', () => {
  assert.deepEqual(resolveWindow('last-week', '2026-12-07', '2026-01-01'), {
    start: '2026-11-30',
    end: '2026-12-06',
    days: 7,
    prevStart: '2026-11-23',
    prevEnd: '2026-11-29',
  });
  assert.deepEqual(resolveWindow('last-week', '2026-12-06', '2026-01-01'), {
    start: '2026-11-30',
    end: '2026-12-06',
    days: 7,
    prevStart: '2026-11-23',
    prevEnd: '2026-11-29',
  });
  assert.deepEqual(resolveWindow('last-week', '2027-01-04', '2026-01-01'), {
    start: '2026-12-28',
    end: '2027-01-03',
    days: 7,
    prevStart: '2026-12-21',
    prevEnd: '2026-12-27',
  });
});

test('last-month 取最近完整自然月（含闰年）', () => {
  assert.deepEqual(resolveWindow('last-month', '2027-01-01', '2026-01-01'), {
    start: '2026-12-01',
    end: '2026-12-31',
    days: 31,
    prevStart: '2026-11-01',
    prevEnd: '2026-11-30',
  });
  assert.deepEqual(resolveWindow('last-month', '2026-03-01', '2026-01-01'), {
    start: '2026-02-01',
    end: '2026-02-28',
    days: 28,
    prevStart: '2026-01-01',
    prevEnd: '2026-01-31',
  });
  assert.deepEqual(resolveWindow('last-month', '2024-03-01', '2024-01-01'), {
    start: '2024-02-01',
    end: '2024-02-29',
    days: 29,
    prevStart: '2024-01-01',
    prevEnd: '2024-01-31',
  });
  assert.deepEqual(resolveWindow('last-month', '2026-12-31', '2026-01-01'), {
    start: '2026-12-01',
    end: '2026-12-31',
    days: 31,
    prevStart: '2026-11-01',
    prevEnd: '2026-11-30',
  });
  assert.deepEqual(resolveWindow('last-month', '2026-12-30', '2026-01-01'), {
    start: '2026-11-01',
    end: '2026-11-30',
    days: 30,
    prevStart: '2026-10-01',
    prevEnd: '2026-10-31',
  });
});

test('last-week 周报文件名用自然周结束日', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-week-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    for (let i = 0; i < 7; i++) {
      const date = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'][i];
      const r = row({ date, repo: 'a/one' });
      fs.writeFileSync(path.join(tmp, 'data', `${date}.daily.jsonl`), JSON.stringify(r) + '\n');
    }
    const originalLog = console.log;
    console.log = () => {};
    let result;
    try {
      result = run({ data: tmp, window: 'last-week', format: 'weekly', date: '2026-12-06' });
    } finally {
      console.log = originalLog;
    }
    assert.equal(path.basename(result.out), '2026-W49-weekly.md');
    assert.ok(fs.existsSync(result.out));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('last-month 月报文件名用自然月结束日', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-month-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    for (let d = 1; d <= 31; d++) {
      const date = `2026-12-${String(d).padStart(2, '0')}`;
      const r = row({ date, repo: 'a/one' });
      fs.writeFileSync(path.join(tmp, 'data', `${date}.daily.jsonl`), JSON.stringify(r) + '\n');
    }
    const originalLog = console.log;
    console.log = () => {};
    let result;
    try {
      result = run({ data: tmp, window: 'last-month', format: 'monthly', date: '2026-12-31' });
    } finally {
      console.log = originalLog;
    }
    assert.equal(path.basename(result.out), '2026-12-monthly.md');
    assert.ok(fs.existsSync(result.out));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('--json 只输出指标，不写报告', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-analyze-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    const r = row({ date: '2026-12-02', repo: 'a/one' });
    fs.writeFileSync(path.join(tmp, 'data', '2026-12-02.daily.jsonl'), JSON.stringify(r) + '\n');
    const originalLog = console.log;
    console.log = () => {};
    let result;
    try {
      result = run({ data: tmp, window: '7d', format: 'weekly', date: '2026-12-02', json: true });
    } finally {
      console.log = originalLog;
    }
    assert.equal(result.wrote, false);
    assert.equal(fs.existsSync(path.join(tmp, 'reports')), false, '--json 不应创建 reports');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fetchTrendingHtml } from './lib/fetch.mjs';
import { parseTrending } from './lib/parse.mjs';
import { enrichRepos } from './lib/enrich.mjs';
import { classify, detectNoise, TAXONOMY_VERSION } from './lib/taxonomy.mjs';
import { localDate } from './lib/stats.mjs';
import { SINCE_VALUES, writeSnapshot, markFailed, clearFailed, snapshotPath, listSnapshots, readSnapshot } from './lib/store.mjs';
import { assertPageSize } from './lib/guard.mjs';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 代理是本机事实，不写进 SKILL.md：--proxy > GITHUB_TRENDING_PROXY > config.local.json
// Node 的 fetch 只认进程级环境代理，所以需要带 NODE_USE_ENV_PROXY=1 重启自己一次。
function resolveProxy(argv) {
  const i = argv.indexOf('--proxy');
  if (i > -1 && argv[i + 1]) return argv[i + 1];
  if (process.env.GITHUB_TRENDING_PROXY) return process.env.GITHUB_TRENDING_PROXY;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'config.local.json'), 'utf8'));
    if (cfg.proxy) return String(cfg.proxy);
  } catch {
    /* 没有配置文件是正常情况 */
  }
  return '';
}
const PROXY = resolveProxy(process.argv);
if (PROXY && process.env.NODE_USE_ENV_PROXY !== '1') {
  const r = spawnSync(process.execPath, process.argv.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, HTTPS_PROXY: PROXY, HTTP_PROXY: PROXY, ALL_PROXY: PROXY, NODE_USE_ENV_PROXY: '1' },
  });
  process.exit(r.status ?? 1);
}

const HELP = `用法:
  node collect.mjs --out <dir> [--date YYYY-MM-DD] [--since all|daily|weekly|monthly]
                   [--language <lang>] [--no-enrich] [--min-interval 6h] [--force] [--json]

退出码: 0 正常 / 2 部分补全失败 / 3 抓取失败`;

function parseArgs(argv) {
  const a = { out: path.resolve(process.cwd(), 'docs/github-trending'), since: 'all', enrich: true, force: false, json: false, minIntervalMs: 6 * 3600 * 1000, language: '' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--out') a.out = path.resolve(argv[++i]);
    else if (k === '--date') a.date = argv[++i];
    else if (k === '--since') a.since = argv[++i];
    else if (k === '--language') a.language = argv[++i];
    else if (k === '--no-enrich') a.enrich = false;
    else if (k === '--force') a.force = true;
    else if (k === '--json') a.json = true;
    else if (k === '--min-interval') a.minIntervalMs = parseInterval(argv[++i]);
    else if (k === '--proxy') i++; // 已在上方处理
    else if (k === '--help' || k === '-h') {
      console.log(HELP);
      process.exit(0);
    } else throw new Error(`未知参数: ${k}`);
  }
  if (a.since !== 'all' && !SINCE_VALUES.includes(a.since)) throw new Error(`--since 只能是 all|${SINCE_VALUES.join('|')}`);
  if (a.date && !/^\d{4}-\d{2}-\d{2}$/.test(a.date)) throw new Error('--date 格式必须是 YYYY-MM-DD');
  return a;
}

function parseInterval(s) {
  const m = String(s || '').match(/^(\d+)([smhd])$/);
  if (!m) throw new Error(`--min-interval 格式: 如 6h / 30m / 1d`);
  const mult = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]];
  return Number(m[1]) * mult;
}

// fetched_at 存 UTC（带 Z），跨时区无歧义；date 用本机/配置时区

/** 页面上榜条数的健全性检查：太少或相比上次骤变，多半是页面改版而不是榜单变了。 */
function previousCounts(out, date, since) {
  return listSnapshots(out)
    .filter((s) => s.since === since && s.date < date)
    .map((s) => (readSnapshot(out, s.date, since) ?? []).length);
}

async function collectOne({ since, date, out, language, enrich, force, minIntervalMs }) {
  const file = snapshotPath(out, date, since);
  if (fs.existsSync(file) && !force && minIntervalMs > 0) {
    const age = Date.now() - fs.statSync(file).mtimeMs;
    if (age < minIntervalMs) {
      return { since, skipped: true, reason: `snapshot ${Math.round(age / 60000)}min old (min-interval)` };
    }
  }

  const { html, ms, attempts } = await fetchTrendingHtml({ since, language });
  const parsed = parseTrending(html, { since });
  assertPageSize(parsed.length, previousCounts(out, date, since));

  const enriched = enrich ? await enrichRepos(parsed.map((r) => r.repo)) : new Map();
  let enrichFailures = 0;

  const rows = parsed.map((r) => {
    const e = enriched.get(r.repo) ?? {};
    if (e.error) enrichFailures++;
    const base = {
      date,
      since,
      fetched_at: new Date().toISOString(),
      rank: r.rank,
      repo: r.repo,
      url: r.url,
      description: r.description,
      language: r.language ?? e.language_api ?? null,
      stars_total: e.stars_total ?? r.stars_total,
      forks: e.forks ?? r.forks,
      heat: r.heat,
      heat_label: r.heat_label,
      created_at: e.created_at ?? null,
      topics: e.topics ?? [],
      license: e.license ?? null,
      open_issues: e.open_issues ?? null,
      owner_type: e.owner_type ?? null,
      taxonomy_version: TAXONOMY_VERSION,
    };
    base.category = classify(base);
    const noise = detectNoise(base);
    base.is_noise = noise.is_noise;
    base.noise_reason = noise.noise_reason;
    if (e.error) base.enrich_error = e.error;
    return base;
  });

  const existed = fs.existsSync(file);
  if (existed) {
    // 覆盖旧快照要留痕：trending 一天内会变，覆盖等于换了一份事实
    fs.appendFileSync(
      path.join(out, 'data', '.overwrites.jsonl'),
      JSON.stringify({ date, since, at: new Date().toISOString(), oldBytes: fs.statSync(file).size }) + '\n',
    );
  }
  writeSnapshot(out, date, since, rows);
  clearFailed(out, date, since);
  return { since, rows: rows.length, enrichFailures, ms, attempts, file };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const date = args.date || localDate();
  const list = args.since === 'all' ? SINCE_VALUES : [args.since];

  const results = [];
  let failed = 0;
  for (const since of list) {
    try {
      const r = await collectOne({ since, date, out: args.out, language: args.language, enrich: args.enrich, force: args.force, minIntervalMs: args.minIntervalMs });
      results.push(r);
      if (r.skipped) console.log(`skip  ${date} ${since}: ${r.reason}`);
      else console.log(`ok    ${date} ${since}: ${r.rows} repos, enrich-fail ${r.enrichFailures}, ${r.ms}ms (${r.attempts} attempt)`);
    } catch (e) {
      failed++;
      const marker = markFailed(args.out, date, since, e.message);
      const hint = PROXY ? '' : '｜直连被掐断时配代理：GITHUB_TRENDING_PROXY=<url> 或 config.local.json';
      console.error(`fail  ${date} ${since}: ${e.message} ${hint} → ${marker}`);
    }
  }

  if (args.json) console.log(JSON.stringify({ date, results, failed }, null, 2));

  const enrichFailures = results.reduce((s, r) => s + (r.enrichFailures || 0), 0);
  if (failed) process.exit(3);
  if (enrichFailures) process.exit(2);
  process.exit(0);
}

main().catch((e) => {
  console.error(`fatal: ${e.message}`);
  process.exit(3);
});

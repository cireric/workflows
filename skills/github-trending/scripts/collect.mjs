#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fetchTrendingHtml, trendingUrl } from './lib/fetch.mjs';
import { parseTrending, EmptyTrendingPage } from './lib/parse.mjs';
import { enrichRepos } from './lib/enrich.mjs';
import { classify, detectNoise, TAXONOMY_VERSION } from './lib/taxonomy.mjs';
import { localDate } from './lib/stats.mjs';
import { isInvokedDirectly } from './lib/invoked.mjs';
import {
  SINCE_VALUES,
  writeSnapshot,
  markFailed,
  clearFailed,
  snapshotPath,
  markNeedsReview,
  clearNeedsReview,
  normalizeLanguage,
} from './lib/store.mjs';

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

/** 空页面的三条核对步骤：给人看的文案，留在展示层，store 只存事实字段。 */
const REVIEW_CHECKLIST = [
  '1. 打开 page_url，确认页面此刻是否真的没有榜单条目（滚动到列表位置看有没有仓库卡片）。',
  '2. 页面上有条目 → 技能解析器跟不上页面结构，属技能缺陷：保存页面 HTML 更新 scripts/fixtures/，再改 lib/parse.mjs。',
  '3. 页面上确实为空 → 这是页面事实，不是故障：人工确认后删除本文件，按实际情况决定是否补采。',
];

const HELP = `用法:
  node collect.mjs --out <dir> [--date YYYY-MM-DD] [--since all|daily|weekly|monthly]
                   [--language <lang>] [--no-enrich] [--min-interval 6h] [--force] [--json]

退出码: 0 正常 / 2 部分补全失败 / 3 抓取失败 / 4 页面无条目，需人工核对（写 .review-<date>-<since>.json）`;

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
  a.language = normalizeLanguage(a.language);
  return a;
}

function parseInterval(s) {
  const m = String(s || '').match(/^(\d+)([smhd])$/);
  if (!m) throw new Error(`--min-interval 格式: 如 6h / 30m / 1d`);
  const mult = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]];
  return Number(m[1]) * mult;
}

// fetched_at 存 UTC（带 Z），跨时区无歧义；date 用本机/配置时区

/**
 * 采一档。fetchHtml / parse / enrich 可注入，测试据此在不联网的前提下走完整编排，
 * 包括「写快照后清标记」这类只有编排层才看得见的契约。
 */
export async function collectOne({
  since,
  date,
  out,
  language = '',
  enrich = true,
  force = false,
  minIntervalMs = 6 * 3600 * 1000,
  fetchHtml = fetchTrendingHtml,
  parse = parseTrending,
  enrichReposFn = enrichRepos,
}) {
  const file = snapshotPath(out, date, since, language);
  if (fs.existsSync(file) && !force && minIntervalMs > 0) {
    const age = Date.now() - fs.statSync(file).mtimeMs;
    if (age < minIntervalMs) {
      return { since, skipped: true, reason: `snapshot ${Math.round(age / 60000)}min old (min-interval)` };
    }
  }

  const { html, ms, attempts } = await fetchHtml({ since, language });
  // 条数由页面决定，parseTrending 内部只校验「解析行数 = 页面上榜条目数」，不与历史比。
  let parsed;
  try {
    parsed = parse(html, { since });
  } catch (e) {
    if (!(e instanceof EmptyTrendingPage)) throw e;
    // 页面 200 但一个条目都没有：脚本无法自证是「此刻确实空」还是「页面改版」。
    // 不写快照、不重试，留下核对凭据交给 agent 请人验页面。
    throw Object.assign(e, {
      needsReview: {
        url: trendingUrl({ since, language }),
        htmlBytes: html.length,
        fetchedAt: new Date().toISOString(),
        blocks: e.blocks ?? 0,
        confirmedEmpty: Boolean(e.confirmed),
      },
    });
  }

  const enriched = enrich ? await enrichReposFn(parsed.map((r) => r.repo)) : new Map();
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
      JSON.stringify({ date, since, language, at: new Date().toISOString(), oldBytes: fs.statSync(file).size }) + '\n',
    );
  }
  writeSnapshot(out, date, since, rows, language);
  clearFailed(out, date, since);
  clearNeedsReview(out, date, since);
  return { since, rows: rows.length, enrichFailures, ms, attempts, file };
}

export async function main(argv = process.argv.slice(2), { collect = collectOne, log = console } = {}) {
  const args = parseArgs(argv);
  const date = args.date || localDate();
  const list = args.since === 'all' ? SINCE_VALUES : [args.since];

  const results = [];
  let failed = 0;
  let needsReview = 0;
  for (const since of list) {
    try {
      const r = await collect({ since, date, out: args.out, language: args.language, enrich: args.enrich, force: args.force, minIntervalMs: args.minIntervalMs });
      results.push(r);
      if (r.skipped) log.log(`skip  ${date} ${since}: ${r.reason}`);
      else log.log(`ok    ${date} ${since}: ${r.rows} repos, enrich-fail ${r.enrichFailures}, ${r.ms}ms (${r.attempts} attempt)`);
    } catch (e) {
      if (e.needsReview) {
        // 空页面：不是网络故障，重试没有意义。留凭据 + 打印核对清单，由 agent 请人验证真实页面。
        needsReview++;
        const { url, htmlBytes, fetchedAt, blocks, confirmedEmpty } = e.needsReview;
        const marker = markNeedsReview(args.out, date, since, {
          reason: confirmedEmpty
            ? `页面 ${url} 抓取成功（${htmlBytes} 字节），页面自带空状态文案：该榜此刻确实没有榜单条目`
            : `页面 ${url} 抓取成功（${htmlBytes} 字节）但既没有榜单条目、也没有空状态文案，疑似页面改版`,
          confirmed_empty: confirmedEmpty,
          page_url: url,
          language: args.language || null,
          fetched_at: fetchedAt,
          html_bytes: htmlBytes,
          blocks,
          check: REVIEW_CHECKLIST,
        });
        log.error(`review ${date} ${since}: ${e.message}`);
        log.error(`       页面 ${url} 返回 200、${htmlBytes} 字节，但 0 个榜单条目。`);
        log.error(
          confirmedEmpty
            ? '       页面自带空状态文案，可确认该榜此刻为空（不是解析器漏读）；是否补采由你决定。'
            : '       页面既无条目也无空状态文案：需要人核对真实页面，疑似解析器跟不上结构。',
        );
        log.error(`       核对清单与凭据 → ${marker}`);
        continue;
      }
      failed++;
      const marker = markFailed(args.out, date, since, e.message);
      const hint = PROXY ? '' : '｜直连被掐断时配代理：GITHUB_TRENDING_PROXY=<url> 或 config.local.json';
      log.error(`fail  ${date} ${since}: ${e.message} ${hint} → ${marker}`);
    }
  }

  if (args.json) log.log(JSON.stringify({ date, results, failed, needsReview }, null, 2));

  const enrichFailures = results.reduce((s, r) => s + (r.enrichFailures || 0), 0);
  if (needsReview) return 4;
  if (failed) return 3;
  if (enrichFailures) return 2;
  return 0;
}

// 用 exitCode 而不是 process.exit()：fetch 的 abort 定时器可能还挂在事件循环里，
// 硬切进程在 Windows 上会让 libuv 崩溃（退出码变成 0xC0000409），
// 调用方就无法把「需人工核对」和「进程崩了」区分开。
if (isInvokedDirectly(import.meta.url)) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((e) => {
      log.error(`fatal: ${e.message}`);
      process.exitCode = 3;
    });
}

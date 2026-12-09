#!/usr/bin/env node
import path from 'node:path';
import { listSnapshots, readSnapshot, writeSnapshot, defaultDataRoot } from './lib/store.mjs';
import { enrichRepos } from './lib/enrich.mjs';
import { isInvokedDirectly } from './lib/invoked.mjs';

const HELP = `用法:
  node repair.mjs --data <dir> [--date YYYY-MM-DD] [--since daily|weekly|monthly] [--dry-run]

只补元数据空洞（enrich_error / 缺 created_at），不重抓榜单。`;

function parseArgs(argv) {
  const a = { data: defaultDataRoot(), dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--data') a.data = path.resolve(argv[++i]);
    else if (k === '--date') a.date = argv[++i];
    else if (k === '--since') a.since = argv[++i];
    else if (k === '--dry-run') a.dryRun = true;
    else if (k === '--help' || k === '-h') {
      console.log(HELP);
      process.exit(0);
    } else throw new Error(`未知参数: ${k}`);
  }
  return a;
}

const hasHole = (r) => Boolean(r.enrich_error) || !r.created_at;

function merge(row, meta) {
  row.created_at ??= meta.created_at ?? null;
  row.topics = row.topics?.length ? row.topics : meta.topics ?? [];
  row.license ??= meta.license ?? null;
  row.open_issues ??= meta.open_issues ?? null;
  row.owner_type ??= meta.owner_type ?? null;
  row.forks ??= meta.forks ?? null;
  if (meta.stars_total != null) row.stars_total = meta.stars_total;
  if (!row.language && meta.language_api) row.language = meta.language_api;
  delete row.enrich_error;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await repair(args, { log: console });
}

/**
 * 回补元数据空洞。enrichFn 可注入，测试据此在不联网的前提下验证「只补洞、不动好行」。
 * @returns {{scanned:number, holes:number, repaired:number}}
 */
export async function repair(args, { enrichFn = enrichRepos, log = console } = {}) {
  const snaps = listSnapshots(args.data).filter(
    (s) => (!args.since || s.since === args.since) && (!args.date || s.date === args.date),
  );
  if (!snaps.length) throw new Error('没有匹配的快照');

  let scanned = 0;
  let holes = 0;
  let repaired = 0;

  for (const snap of snaps) {
    const rows = readSnapshot(args.data, snap.date, snap.since, snap.language) ?? [];
    scanned += rows.length;
    const broken = rows.filter(hasHole);
    if (!broken.length) continue;
    holes += broken.length;

    const tag = `${snap.date} ${snap.since}${snap.language ? ` [${snap.language}]` : ''}`;
    if (args.dryRun) {
      log.log(`dry-run ${tag}: ${broken.length} 条待补`);
      continue;
    }

    const meta = await enrichFn(broken.map((r) => r.repo));
    let fixed = 0;
    for (const row of broken) {
      const m = meta.get(row.repo);
      if (!m || m.error) continue;
      merge(row, m);
      fixed++;
    }
    if (fixed) {
      writeSnapshot(args.data, snap.date, snap.since, rows, snap.language);
      log.log(`repaired ${tag}: ${fixed}/${broken.length}`);
    } else {
      log.log(`skipped  ${tag}: 补全失败（token 或网络）`);
    }
    repaired += fixed;
  }

  log.log(`scanned ${scanned} rows, holes ${holes}, repaired ${repaired}`);
  if (!args.dryRun && holes && !repaired) process.exitCode = 2;
  return { scanned, holes, repaired };
}

if (isInvokedDirectly(import.meta.url)) {
  try {
    await main();
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}

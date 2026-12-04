#!/usr/bin/env node
import path from 'node:path';
import { readRange } from './lib/store.mjs';
import { CATEGORY_LABEL } from './lib/taxonomy.mjs';

const HELP = `用法:
  node query.mjs --data <dir> [--repo o/n] [--language python] [--category ai-agent]
                 [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--since daily|weekly|monthly]
                 [--top 20] [--json]`;

function parseArgs(argv) {
  const a = { data: path.resolve(process.cwd(), 'docs/github-trending'), top: 20 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--data') a.data = path.resolve(argv[++i]);
    else if (k === '--repo') a.repo = argv[++i].toLowerCase();
    else if (k === '--language') a.language = argv[++i].toLowerCase();
    else if (k === '--category') a.category = argv[++i].toLowerCase();
    else if (k === '--from') a.from = argv[++i];
    else if (k === '--to') a.to = argv[++i];
    else if (k === '--since') a.since = argv[++i];    else if (k === '--top') a.top = Number(argv[++i]);
    else if (k === '--json') a.json = true;
    else if (k === '--help' || k === '-h') {
      console.log(HELP);
      process.exit(0);
    } else throw new Error(`未知参数: ${k}`);
  }
  return a;
}

const labelToId = new Map(Object.entries(CATEGORY_LABEL).map(([id, label]) => [label.toLowerCase(), id]));

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.since && !['daily', 'weekly', 'monthly'].includes(a.since)) throw new Error('--since 只能是 daily|weekly|monthly');
  let rows = readRange(a.data, { from: a.from, to: a.to, since: a.since });

  if (a.repo) rows = rows.filter((r) => r.repo.toLowerCase().includes(a.repo));
  if (a.language) rows = rows.filter((r) => (r.language || '').toLowerCase() === a.language);
  if (a.category) {
    const id = labelToId.get(a.category) ?? a.category;
    rows = rows.filter((r) => r.category === id);
  }

  rows.sort((x, y) => (x.date === y.date ? (x.since === y.since ? x.rank - y.rank : x.since.localeCompare(y.since)) : y.date.localeCompare(x.date)));
  const top = rows.slice(0, a.top);

  if (a.json) {
    console.log(JSON.stringify({ total: rows.length, rows: top }, null, 2));
    return;
  }
  if (!rows.length) {
    console.log('no rows matched');
    return;
  }
  console.log(`# ${rows.length} rows matched, showing ${top.length}\n`);
  console.log('| date | band | # | repo | category | lang | heat |');
  console.log('| --- | --- | --- | --- | --- | --- | --- |');
  for (const r of top) {
    console.log(`| ${r.date} | ${r.since} | ${r.rank} | ${r.repo} | ${CATEGORY_LABEL[r.category] ?? r.category} | ${r.language ?? '-'} | ${r.heat ?? '-'} |`);
  }
}

try {
  main();
} catch (e) {
  console.error(`error: ${e.message}`);
  process.exit(1);
}

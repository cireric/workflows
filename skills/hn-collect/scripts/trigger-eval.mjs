#!/usr/bin/env node
// 触发率评分：把一组 should_trigger 查询与分类器的判断对比，算准确率/精确率/召回率。
// 用法：
//   node trigger-eval.mjs --queries evals/trigger-queries.json --judgments judge-1.json [--json]
// judgments 形如 [{"id":1,"triggered":true}] 或 {"1":true}。
// 这只是评分器；判断由模型/人给出，DSH 里可用子代理做分类。

import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

export function scoreJudgments(queries, judgments) {
  const byId = new Map()
  if (Array.isArray(judgments)) {
    for (const j of judgments) byId.set(String(j.id), Boolean(j.triggered))
  } else {
    for (const [id, value] of Object.entries(judgments ?? {})) byId.set(String(id), Boolean(value))
  }

  let tp = 0, fp = 0, tn = 0, fn = 0
  const falsePositives = []
  const falseNegatives = []
  for (const q of queries) {
    const got = byId.get(String(q.id))
    if (got === undefined) throw new Error('judgments 缺少 id=' + q.id)
    if (q.should_trigger && got) tp += 1
    else if (q.should_trigger && !got) { fn += 1; falseNegatives.push(q) }
    else if (!q.should_trigger && got) { fp += 1; falsePositives.push(q) }
    else tn += 1
  }

  const total = queries.length
  return {
    total, tp, fp, tn, fn,
    accuracy: total === 0 ? 0 : (tp + tn) / total,
    precision: tp + fp === 0 ? 1 : tp / (tp + fp),
    recall: tp + fn === 0 ? 1 : tp / (tp + fn),
    falsePositives, falseNegatives,
  }
}

export function formatReport(result) {
  const pct = (x) => (x * 100).toFixed(1) + '%'
  const lines = [
    '准确率 ' + pct(result.accuracy) + '（' + (result.tp + result.tn) + '/' + result.total + '）' +
      '  精确率 ' + pct(result.precision) + '  召回率 ' + pct(result.recall),
    'TP=' + result.tp + ' FP=' + result.fp + ' TN=' + result.tn + ' FN=' + result.fn,
  ]
  if (result.falsePositives.length > 0) {
    lines.push('误触发（应不触发却触发）：')
    for (const q of result.falsePositives) lines.push('  - #' + q.id + ' ' + q.query)
  }
  if (result.falseNegatives.length > 0) {
    lines.push('漏触发（应触发却未触发）：')
    for (const q of result.falseNegatives) lines.push('  - #' + q.id + ' ' + q.query)
  }
  return lines.join('\n')
}

export async function runTriggerEval(opts) {
  const queries = JSON.parse(await readFile(opts.queries, 'utf8'))
  const judgments = JSON.parse(await readFile(opts.judgments, 'utf8'))
  const result = scoreJudgments(queries, judgments)
  const text = opts.json ? JSON.stringify(result, null, 2) : formatReport(result);
  (opts.stdout ?? ((s) => process.stdout.write(s + '\n')))(text)
  return { exitCode: 0, result }
}

async function main() {
  const argv = process.argv.slice(2)
  const opts = { queries: null, judgments: null, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--queries') opts.queries = argv[++i]
    else if (a === '--judgments') opts.judgments = argv[++i]
    else if (a === '--json') opts.json = true
    else if (a === '--help') {
      process.stdout.write('用法：node trigger-eval.mjs --queries <json> --judgments <json> [--json]\n')
      process.exit(0)
    } else {
      process.stderr.write('[error] 未知参数: ' + a + '\n')
      process.exit(2)
    }
  }
  if (!opts.queries || !opts.judgments) {
    process.stderr.write('[error] 需要 --queries 与 --judgments\n')
    process.exit(2)
  }
  const result = await runTriggerEval(opts)
  process.exit(result.exitCode)
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) await main()

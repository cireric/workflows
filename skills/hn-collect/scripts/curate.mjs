#!/usr/bin/env node
// 档案分层与清理候选：算出热/温/冷三区，给出可复核的清理候选。默认 dry-run。
//
// 判据只用可跨轮比较的字段：age（first_seen 起算）、observations（在噪音地板以上
// 活了几轮）、note（人写过的判断）。刻意不用 score —— 那是时点快照，跨条目不可比。
//
// 用法：
//   node curate.mjs --out <dir>            只报告，不改文件
//   node curate.mjs --out <dir> --apply    备份后把候选移到 archive-cold.jsonl

import { readFile, writeFile, rename, copyFile, readdir, unlink } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runRender } from './render.mjs'

const DAY = 86400000
export const HOT_DAYS = 14
export const COLD_DAYS = 90

function ageDaysOf(record, nowMs) {
  const ms = Date.parse(String(record.first_seen ?? record.created_at ?? ''))
  return Number.isFinite(ms) ? (nowMs - ms) / DAY : NaN
}

/**
 * 纯函数：分层 + 清理候选。
 * 候选必须同时满足：超龄、observations 不超过阈值、note 为空（可选：无标签）。
 * 没有 first_seen 的旧记录一律不算候选 —— 不知道它多老，就别删。
 */
export function planCuration(rows, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now()
  const minAgeDays = Number(opts.minAgeDays ?? COLD_DAYS)
  const minObs = Number(opts.minObs ?? 1)
  const keepTagged = opts.keepTagged === true

  const tiers = { hot: [], warm: [], cold: [], undated: [] }
  for (const r of rows) {
    const d = ageDaysOf(r, nowMs)
    if (!Number.isFinite(d)) tiers.undated.push(r)
    else if (d <= HOT_DAYS) tiers.hot.push(r)
    else if (d <= COLD_DAYS) tiers.warm.push(r)
    else tiers.cold.push(r)
  }

  const candidates = rows.filter((r) => {
    const d = ageDaysOf(r, nowMs)
    if (!Number.isFinite(d) || d <= minAgeDays) return false
    if (Number(r.observations ?? 1) > minObs) return false
    if (String(r.note ?? '').trim() !== '') return false
    if (keepTagged && (Array.isArray(r.tags) ? r.tags.length : 0) > 0) return false
    return true
  })

  return { tiers, candidates }
}

const HELP = '用法：node curate.mjs --out <档案目录> [选项]\n\n' +
  '  --out <dir>             档案目录（默认 docs/hackernews）\n' +
  '  --min-age-days <N>      超过 N 天才进入候选（默认 90）\n' +
  '  --min-observations <N>  observations 不超过 N 才算「瞬间热度」（默认 1）\n' +
  '  --keep-tagged           有标签的一律保留\n' +
  '  --apply                 备份后把候选移到 archive-cold.jsonl\n' +
  '  --keep-backups <n>      只保留最近 n 个 archive.jsonl.bak.*（默认 5；0 = 全部保留）\n' +
  '  --no-render             --apply 之后不自动重渲染 index.html\n' +
  '  --now <iso>             注入当前时间\n' +
  '  --help                  打印本说明\n\n' +
  '默认 dry-run：只报告，不改任何文件。注意 --min-age-days 设得太小会把刚收的新帖\n' +
  '（observations 还是 1）当成噪音，务必配合时间下限使用。'

export function parseArgs(argv) {
  const out = { out: 'docs/hackernews', minAgeDays: COLD_DAYS, minObs: 1, keepTagged: false, apply: false, keepBackups: 5, render: true, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(a + ' 缺少取值')
      return v
    }
    switch (a) {
      case '--out': out.out = next(); break
      case '--min-age-days': out.minAgeDays = Number(next()); break
      case '--min-observations': out.minObs = Number(next()); break
      case '--keep-tagged': out.keepTagged = true; break
      case '--apply': out.apply = true; break
      case '--keep-backups': out.keepBackups = Number(next()); break
      case '--no-render': out.render = false; break
      case '--now': out.now = next(); break
      case '--help': out.help = true; break
      default: throw new Error('未知参数: ' + a)
    }
  }
  return out
}

export async function runCuration(opts = {}) {
  const out = opts.out ?? 'docs/hackernews'
  const nowMs = opts.now ? Date.parse(opts.now) : Date.now()
  const stdout = opts.stdout ?? ((s) => process.stdout.write(s + '\n'))

  if (opts.help === true) {
    stdout(HELP)
    return { exitCode: 0, tiers: null, candidates: [] }
  }
  if (!Number.isFinite(nowMs)) {
    stdout('[error] --now 无法解析')
    return { exitCode: 1, tiers: null, candidates: [] }
  }

  const archivePath = join(out, 'archive.jsonl')
  let text
  try {
    text = await readFile(archivePath, 'utf8')
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
    stdout('[curate] 档案不存在：' + archivePath)
    return { exitCode: 0, tiers: null, candidates: [] }
  }

  let corrupt = 0
  const rows = []
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.trim() === '') continue
    try { rows.push(JSON.parse(line)) } catch { corrupt += 1 }
  }
  if (corrupt > 0) stdout('[warn] 跳过 ' + corrupt + ' 行损坏记录')

  const { tiers, candidates } = planCuration(rows, {
    nowMs,
    minAgeDays: opts.minAgeDays,
    minObs: opts.minObs,
    keepTagged: opts.keepTagged,
  })

  const pad = (s, n) => String(s).padEnd(n)
  stdout('=== 分层 ===')
  stdout('热区  0-' + HOT_DAYS + 'd    ' + pad(tiers.hot.length, 5) + '条')
  stdout('温区  ' + (HOT_DAYS + 1) + '-' + COLD_DAYS + 'd   ' + pad(tiers.warm.length, 5) + '条')
  stdout('冷区  >' + COLD_DAYS + 'd     ' + pad(tiers.cold.length, 5) + '条')
  if (tiers.undated.length > 0) stdout('无日期            ' + pad(tiers.undated.length, 5) + '条（不参与清理）')
  stdout('合计 ' + rows.length + ' 条')

  stdout('')
  stdout('=== 清理候选（age > ' + (opts.minAgeDays ?? COLD_DAYS) + 'd 且 observations <= ' +
    (opts.minObs ?? 1) + ' 且 note 为空' + (opts.keepTagged ? ' 且无标签' : '') + '）===')
  if (candidates.length === 0) {
    stdout('无。没有条目同时满足这三条。')
  } else {
    for (const r of candidates) {
      const d = Math.round(ageDaysOf(r, nowMs))
      stdout('  ' + r.id + '  ' + d + 'd  obs=' + r.observations + '  ' + r.points + 'p  ' +
        String(r.title ?? '').slice(0, 70))
    }
    stdout('共 ' + candidates.length + ' 条')
  }

  if (opts.apply !== true || candidates.length === 0) {
    if (candidates.length > 0) stdout('')
    stdout('[dry-run] 未改动任何文件；确认后加 --apply')
    return { exitCode: 0, tiers, candidates }
  }

  const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, '-')
  const backupPath = archivePath + '.bak.' + stamp
  await copyFile(archivePath, backupPath)

  // 备份保留：默认只留最近 5 个，避免 .bak 无限堆积
  const keepBackups = Number(opts.keepBackups ?? 5)
  if (Number.isFinite(keepBackups) && keepBackups > 0) {
    const dir = dirname(archivePath)
    const backups = (await readdir(dir)).filter((f) => /^archive\.jsonl\.bak\./.test(f)).sort().reverse()
    for (const file of backups.slice(keepBackups)) await unlink(join(dir, file))
  }

  const coldPath = join(out, 'archive-cold.jsonl')
  let coldLines = []
  try {
    coldLines = (await readFile(coldPath, 'utf8')).replace(/^\uFEFF/, '')
      .split(/\r?\n/).filter((l) => l.trim() !== '')
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  const coldIds = new Set(candidates.map((r) => String(r.id)))
  const kept = rows.filter((r) => !coldIds.has(String(r.id)))
  const coldBody = [...coldLines, ...candidates.map((r) => JSON.stringify(r))].join('\n') + '\n'

  await writeFile(coldPath, coldBody, 'utf8')
  const tmpPath = join(dirname(archivePath), '.archive.jsonl.tmp.' + process.pid)
  await writeFile(tmpPath, kept.map((r) => JSON.stringify(r)).join('\n') + (kept.length > 0 ? '\n' : ''), 'utf8')
  await rename(tmpPath, archivePath)

  stdout('')
  stdout('[apply] 备份 ' + backupPath)
  stdout('[apply] ' + candidates.length + ' 条移到 archive-cold.jsonl；archive.jsonl 剩 ' + kept.length + ' 条')
  if (opts.render !== false) {
    try {
      await runRender({ out, now: new Date(nowMs).toISOString(), stdout })
      stdout('[apply] index.html 已重新生成（冷档视图用 render --include-cold）')
    } catch (err) {
      stdout('[warn] index.html 生成失败（档案已正常写入）：' + (err?.message ?? String(err)))
    }
  }
  return { exitCode: 0, tiers, candidates }
}

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (err) {
    process.stderr.write('[error] ' + err.message + '\n')
    process.exit(2)
  }
  const result = await runCuration(args)
  process.exit(result.exitCode)
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) await main()

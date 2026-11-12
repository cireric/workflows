#!/usr/bin/env node
// 只读检索：把档案筛成一小张表放进上下文，避免 agent 读整份 JSONL。
// 用法：
//   node query.mjs --out <dir> [--tag security] [--since 7d] [--all] [--top 20]
//                  [--min-gravity N] [--json]
//
// 默认只检索最近 30 天（按 last_seen）——档案只增不减，默认视图必须有界。

import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readArchive } from './lib/archive.mjs'

const HOUR = 3600

/** 默认检索窗口：档案只增不减，默认视图必须有界；--all 才检索全部历史。 */
export const DEFAULT_SINCE = '30d'

export function parseArgs(argv) {
  const out = { out: 'docs/hackernews', tag: null, since: null, all: false, top: 20, minGravity: null, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(a + ' 缺少取值')
      return v
    }
    switch (a) {
      case '--out': out.out = next(); break
      case '--tag': out.tag = next(); break
      case '--since': out.since = next(); break
      case '--all': out.all = true; break
      case '--top': out.top = Number(next()); break
      case '--min-gravity': out.minGravity = Number(next()); break
      case '--json': out.json = true; break
      case '--help': out.help = true; break
      default: throw new Error('未知参数: ' + a)
    }
  }
  return out
}

function parseSince(value) {
  const m = /^(\d+(?:\.\d+)?)\s*([hd])$/i.exec(String(value).trim())
  if (!m) throw new Error('无法解析 --since: ' + value)
  return Number(m[1]) * (m[2].toLowerCase() === 'd' ? 24 : 1) * HOUR * 1000
}

/** 中文字符占两列：按显示宽度算，否则表格会错位。 */
function displayWidth(text) {
  let width = 0
  for (const ch of String(text)) {
    const code = ch.codePointAt(0)
    width += (code >= 0x1100 && (
      code <= 0x115f || code === 0x2329 || code === 0x232a ||
      (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe19) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6)
    )) ? 2 : 1
  }
  return width
}

function formatTable(items) {
  if (items.length === 0) return '无结果（档案里没有符合条件的条目）'
  const header = ['分数', 'points', '评论', '标签', '标题', '链接']
  const lines = items.map((r) => [
    Number(r.score ?? 0).toFixed(1),
    String(r.points ?? 0),
    String(r.comments ?? 0),
    (r.tags ?? []).join(',') || '-',
    String(r.title ?? '').slice(0, 60),
    r.hn_url ?? '',
  ])
  const widths = header.map((h, i) => Math.max(displayWidth(h), ...lines.map((l) => displayWidth(l[i]))))
  const pad = (s, w) => s + ' '.repeat(Math.max(0, w - displayWidth(s)))
  const row = (cells) => cells.map((c, i) => pad(c, widths[i])).join('  ')
  return [row(header), widths.map((w) => '-'.repeat(w)).join('  '), ...lines.map(row)].join('\n')
}

/**
 * @param {{ out: string, now?: string, tag?: string|null, since?: string|null,
 *           top?: number, minGravity?: number|null, json?: boolean, stdout?: Function }} opts
 */
export async function runQuery(opts) {
  const HELP_TEXT = `用法：node query.mjs --out <档案目录> [选项]

  --out <dir>          档案目录（默认 docs/hackernews）
  --tag <name>         只出该标签（12 个受控标签之一）
  --since <7d|12h>     只看最近这段时间内 last_seen 的条目
  --all                取消默认窗口，检索全部历史
  --top <n>            最多输出多少条（默认 20）
  --min-gravity <n>    只看 score 不低于该值的条目
  --json               输出 JSON 数组（默认是紧凑表格）
  --help               打印本说明

不加 --since 时默认只看最近 ${DEFAULT_SINCE}；要看更早的用 --since 90d 或 --all。`;

  const { out, tag = null, since = null, all = false, top = 20, minGravity = null, json = false,
    help = false, stdout = (s) => process.stdout.write(s + '\n') } = opts

  if (help) {
    stdout(HELP_TEXT)
    return { exitCode: 0, items: [] }
  }

  const nowMs = opts.now ? Date.parse(opts.now) : Date.now()
  if (!Number.isFinite(nowMs)) {
    process.stderr.write('[error] --now 无法解析\n')
    return { exitCode: 1, items: [] }
  }

  const { records } = await readArchive(join(out, 'archive.jsonl'))
  let items = [...records.values()]

  if (tag !== null) items = items.filter((r) => (r.tags ?? []).includes(tag))
  if (minGravity !== null) items = items.filter((r) => Number(r.score ?? 0) >= Number(minGravity))
  const window = all ? null : (since ?? DEFAULT_SINCE)
  if (window !== null) {
    const cutoff = nowMs - parseSince(window)
    items = items.filter((r) => Date.parse(r.last_seen ?? 0) >= cutoff)
  }

  items.sort((a, b) => String(b.last_seen ?? '').localeCompare(String(a.last_seen ?? '')))
  items = items.slice(0, Number(top) || 20)

  if (json) {
    stdout(JSON.stringify(items, null, 2))
  } else {
    const hint = window === null ? '' : '\n窗口：last_seen 在最近 ' + window + ' 内（加 --all 检索全部历史）'
    stdout(formatTable(items) + hint)
  }

  return { exitCode: 0, items }
}

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (err) {
    process.stderr.write('[error] ' + err.message + '\n')
    process.exit(2)
  }
  const result = await runQuery(args)
  process.exit(result.exitCode)
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) await main()
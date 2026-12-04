#!/usr/bin/env node
// 把 archive.jsonl 渲染成一页自包含的 HTML（离线可开，无 CDN、无外部资源）。
// 用法：
//   node render.mjs --out <档案目录>
//
// 设计要点：
//  - 只读 archive.jsonl / .state.json，绝不改写档案；
//  - 标题、note 等字段来自 HN（外部输入），一律转义后再进 HTML；
//  - 链接只放行 http(s)，其余降级成纯文本；
//  - 卡片全部服务端渲染，内联 JS 只做显示/隐藏与排序，禁用 JS 时退化为完整列表。

import { writeFile, rename, mkdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { readArchive } from './lib/archive.mjs'
import { readState } from './lib/state.mjs'

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** 转义进 HTML 文本/属性前必须过这一关：标题与 note 是外部输入。 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch])
}

/**
 * 只放行 http(s)。javascript: / data: / vbscript: 等一律降级为 null。
 * @param {unknown} value
 * @returns {string|null}
 */
export function safeUrl(value) {
  const raw = String(value ?? '').trim()
  if (raw === '') return null
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  return parsed.href
}

/** 链接文字用主机名，去掉 www.；不是合法 URL 就原样显示。 */
function hostLabel(url) {
  const safe = safeUrl(url)
  if (safe === null) return String(url ?? '')
  try {
    return new URL(safe).hostname.replace(/^www\./, '')
  } catch {
    return safe
  }
}

function formatDate(iso) {
  const ms = Date.parse(String(iso ?? ''))
  if (!Number.isFinite(ms)) return '—'
  return new Date(ms).toISOString().slice(0, 10)
}

function formatScore(score) {
  const n = Number(score ?? 0)
  return Number.isFinite(n) ? n.toFixed(1) : '0.0'
}

function isDuplicate(r) {
  return r.duplicate_of !== null && r.duplicate_of !== undefined && String(r.duplicate_of) !== ''
}

/**
 * 档案里的记录 → 页面卡片。纯函数，便于测试。
 * @param {object[]} items
 */
export function buildCards(items) {
  return items.map((r) => {
    const id = String(r.id ?? '')
    const title = String(r.title ?? '(无标题)')
    const hnUrl = safeUrl(r.hn_url)
    const storyUrl = safeUrl(r.url)
    const primary = storyUrl ?? hnUrl
    const tags = Array.isArray(r.tags) ? r.tags.filter((t) => typeof t === 'string') : []
    const note = String(r.note ?? '').trim()
    const searchText = [title, note, tags.join(' '), String(r.author ?? ''), String(r.url_key ?? '')]
      .join(' ')
      .toLowerCase()

    const titleHtml = primary === null
      ? '<span class="title">' + escapeHtml(title) + '</span>'
      : '<a class="title" href="' + escapeHtml(primary) + '" target="_blank" rel="noopener noreferrer">' +
        escapeHtml(title) + '</a>'

    const links = []
    if (hnUrl !== null) {
      links.push('<a class="lnk hn" href="' + escapeHtml(hnUrl) + '" target="_blank" rel="noopener noreferrer">HN 讨论</a>')
    }
    if (storyUrl !== null) {
      links.push('<a class="lnk src" href="' + escapeHtml(storyUrl) + '" target="_blank" rel="noopener noreferrer">' +
        escapeHtml(hostLabel(storyUrl)) + '</a>')
    } else if (r.url) {
      // 有值但不是 http(s)：只显示文本，不给可点击的 href
      links.push('<span class="lnk src dead">' + escapeHtml(String(r.url)) + '</span>')
    }

    const tagHtml = tags.length === 0
      ? '<span class="tag tag-none">未打标</span>'
      : tags.map((t) => '<span class="tag">' + escapeHtml(t) + '</span>').join('')

    return [
      '<article class="card" id="s-' + escapeHtml(id) + '"',
      ' data-tags="' + escapeHtml(tags.join(' ')) + '"',
      ' data-score="' + escapeHtml(formatScore(r.score)) + '"',
      ' data-points="' + escapeHtml(Number(r.points ?? 0)) + '"',
      ' data-comments="' + escapeHtml(Number(r.comments ?? 0)) + '"',
      ' data-time="' + escapeHtml(String(r.created_at ?? r.last_seen ?? '')) + '"',
      ' data-seen="' + escapeHtml(String(r.first_seen ?? r.created_at ?? r.last_seen ?? '')) + '"',
      ' data-text="' + escapeHtml(searchText) + '">',
      '<div class="head">', titleHtml,
      isDuplicate(r) ? '<span class="badge" title="与档案中更早入库的条目同链接">重复</span>' : '',
      r.__cold === true ? '<span class="badge" title="来自 archive-cold.jsonl 的冷档记录">冷档</span>' : '',
      '</div>',
      note === '' ? '' : '<p class="note">' + escapeHtml(note) + '</p>',
      '<div class="meta">',
      '<span class="score" title="脚本算出的重力分">' + escapeHtml(formatScore(r.score)) + '</span>',
      '<span>' + escapeHtml(Number(r.points ?? 0)) + ' 分</span>',
      '<span>' + escapeHtml(Number(r.comments ?? 0)) + ' 评论</span>',
      '<span class="author">' + escapeHtml(String(r.author ?? '')) + '</span>',
      '<time datetime="' + escapeHtml(String(r.created_at ?? '')) + '">' + escapeHtml(formatDate(r.created_at)) + '</time>',
      ...links,
      '</div>',
      '<div class="tags">' + tagHtml + '</div>',
      '</article>',
    ].join('')
  }).join('\n')
}

/** 标签 → 出现次数，降序，便于生成筛选 chips。 */
export function tagCounts(items) {
  const counts = new Map()
  for (const r of items) {
    for (const t of Array.isArray(r.tags) ? r.tags : []) {
      if (typeof t !== 'string') continue
      counts.set(t, (counts.get(t) ?? 0) + 1)
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

const STYLE = [
  ':root { --bg:#fbfaf8; --fg:#1f2328; --muted:#6b7280; --line:#e5e2dc; --card:#fff; --accent:#b45309; --tag-bg:#f1ede6; }',
  '@media (prefers-color-scheme: dark) { :root { --bg:#16181c; --fg:#e6e4e0; --muted:#9aa1ab; --line:#2c3038; --card:#1d2026; --accent:#f0a35e; --tag-bg:#262b33; } }',
  '* { box-sizing: border-box; }',
  'body { margin:0; padding:32px 20px 80px; background:var(--bg); color:var(--fg); font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC","PingFang SC",sans-serif; }',
  '.wrap { max-width:860px; margin:0 auto; }',
  'header h1 { font-size:21px; margin:0 0 6px; letter-spacing:-.01em; }',
  'header .sub { color:var(--muted); font-size:13px; margin:0 0 18px; }',
  '.stats { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:20px; }',
  '.stat { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:7px 12px; font-size:13px; }',
  '.stat b { font-variant-numeric:tabular-nums; }',
  '.controls { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:14px; }',
  '.controls input[type=search] { flex:1 1 220px; min-width:160px; padding:7px 11px; font-size:14px; color:var(--fg); background:var(--card); border:1px solid var(--line); border-radius:8px; }',
  '.controls select { padding:7px 9px; font-size:13px; color:var(--fg); background:var(--card); border:1px solid var(--line); border-radius:8px; }',
  '.chips { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:22px; }',
  '.chip { font-size:12px; padding:4px 10px; border-radius:999px; cursor:pointer; background:var(--tag-bg); color:var(--fg); border:1px solid transparent; font-family:inherit; }',
  '.chip[aria-pressed=true] { border-color:var(--accent); color:var(--accent); font-weight:600; }',
  '.chip .n { color:var(--muted); margin-left:4px; font-variant-numeric:tabular-nums; }',
  '.card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px 16px; margin-bottom:10px; }',
  '.card .head { display:flex; gap:8px; align-items:baseline; }',
  '.card .title { font-size:16px; font-weight:600; line-height:1.4; color:var(--fg); text-decoration:none; }',
  '.card .title:hover { color:var(--accent); text-decoration:underline; }',
  '.card .badge { flex:none; font-size:11px; padding:1px 7px; border-radius:999px; background:var(--tag-bg); color:var(--muted); border:1px solid var(--line); }',
  '.card .note { margin:6px 0 8px; }',
  '.card .meta { display:flex; flex-wrap:wrap; gap:12px; align-items:center; font-size:12.5px; color:var(--muted); }',
  '.card .meta .score { color:var(--accent); font-weight:700; font-variant-numeric:tabular-nums; }',
  '.card .meta .lnk { color:var(--muted); text-decoration:none; border-bottom:1px dotted var(--line); }',
  '.card .meta .lnk:hover { color:var(--accent); border-bottom-color:var(--accent); }',
  '.card .meta .lnk.dead { border-bottom:none; cursor:default; }',
  '.card .tags { display:flex; flex-wrap:wrap; gap:5px; margin-top:9px; }',
  '.tag { font-size:11.5px; padding:2px 8px; border-radius:5px; background:var(--tag-bg); color:var(--muted); }',
  '.tag-none { opacity:.7; font-style:italic; }',
  '.empty { color:var(--muted); padding:40px 0; text-align:center; }',
  '.limit { color:var(--muted); font-size:13px; margin:0 0 12px; }',
  'footer { margin-top:36px; color:var(--muted); font-size:12px; border-top:1px solid var(--line); padding-top:14px; }',
  'footer code { background:var(--tag-bg); padding:1px 5px; border-radius:4px; }',
  '@media print { body { background:#fff; } .controls, .chips { display:none; } .card { break-inside:avoid; } }',
].join('\n')

const SCRIPT = [
  '(function () {',
  '  var list = document.getElementById("list");',
  '  if (!list) return;',
  '  var cards = Array.prototype.slice.call(list.querySelectorAll(".card"));',
  '  var q = document.getElementById("q");',
  '  var sortSel = document.getElementById("sort");',
  '  var chips = Array.prototype.slice.call(document.querySelectorAll(".chip"));',
  '  var winSel = document.getElementById("win");',
  '  var shown = document.getElementById("shown");',
  '  var emptyMsg = document.getElementById("filtered-empty");',
  '  var activeTag = null;',
  '  function apply() {',
  '    var needle = q ? q.value.trim().toLowerCase() : "";',
  '    var winDays = winSel ? Number(winSel.value) : 0;',
  '    var cutoff = winDays > 0 ? Date.now() - winDays * 86400000 : 0;',
  '    var visible = 0;',
  '    cards.forEach(function (card) {',
  '      var okTag = !activeTag || (" " + card.dataset.tags + " ").indexOf(" " + activeTag + " ") !== -1;',
  '      var okText = !needle || card.dataset.text.indexOf(needle) !== -1;',
  '      var seen = card.dataset.seen ? Date.parse(card.dataset.seen) : NaN;',
  '      var okWin = cutoff === 0 || !isFinite(seen) || seen >= cutoff;',
  '      var show = okTag && okText && okWin;',
  '      card.hidden = !show;',
  '      if (show) visible += 1;',
  '    });',
  '    if (shown) shown.textContent = String(visible);',
  '    if (emptyMsg) emptyMsg.hidden = visible !== 0 || cards.length === 0;',
  '  }',
  '  function resort() {',
  '    var key = sortSel ? sortSel.value : "score";',
  '    var sorted = cards.slice().sort(function (a, b) {',
  '      if (key === "time") return String(b.dataset.time).localeCompare(String(a.dataset.time));',
  '      if (key === "points") return Number(b.dataset.points) - Number(a.dataset.points);',
  '      if (key === "comments") return Number(b.dataset.comments) - Number(a.dataset.comments);',
  '      return Number(b.dataset.score) - Number(a.dataset.score);',
  '    });',
  '    sorted.forEach(function (card) { list.appendChild(card); });',
  '  }',
  '  chips.forEach(function (chip) {',
  '    chip.addEventListener("click", function () {',
  '      var tag = chip.dataset.tag || null;',
  '      activeTag = activeTag === tag ? null : tag;',
  '      chips.forEach(function (c) { c.setAttribute("aria-pressed", c.dataset.tag === activeTag ? "true" : "false"); });',
  '      apply();',
  '    });',
  '  });',
  '  if (q) q.addEventListener("input", apply);',
  '  if (sortSel) sortSel.addEventListener("change", resort);',
  '  if (winSel) winSel.addEventListener("change", apply);',
  '  apply();',
  '})();',
].join('\n')

/**
 * 渲染整页 HTML。纯函数：给定记录与时间，输出稳定字符串。
 * @param {{ items: object[], generatedAt: string, lastSuccessAt?: string|null }} input
 */
export function renderHtml(input) {
  const items = Array.isArray(input.items) ? input.items : []
  const total = items.length
  const maxCards = Math.max(0, Number(input.maxCards ?? 0) || 0)
  const sorted = [...items].sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0))
    .slice(0, maxCards > 0 ? maxCards : undefined)
  const tagged = items.filter((r) => (Array.isArray(r.tags) ? r.tags.length > 0 : false)).length
  const pending = items.length - tagged
  const dupes = items.filter(isDuplicate).length
  const coldCount = items.filter((r) => r.__cold === true).length

  const dates = items.map((r) => String(r.created_at ?? '')).filter((s) => Number.isFinite(Date.parse(s))).sort()
  const span = dates.length === 0
    ? '—'
    : dates[0].slice(0, 10) + ' → ' + dates[dates.length - 1].slice(0, 10)

  const chips = tagCounts(items).map(([tag, n]) =>
    '<button class="chip" type="button" data-tag="' + escapeHtml(tag) + '" aria-pressed="false">' +
    escapeHtml(tag) + '<span class="n">' + escapeHtml(n) + '</span></button>'
  ).join('\n')

  const cardsHtml = sorted.length === 0
    ? '<p class="empty">档案还是空的。跑一次 <code>collect.mjs</code> 之后这里就会出现帖子。</p>'
    : buildCards(sorted)
  const limitHtml = total > sorted.length
    ? '<p class="limit">只显示分数最高的 ' + escapeHtml(sorted.length) + ' 条（共 ' + escapeHtml(total) +
      ' 条）；其余用 <code>query.mjs</code> 检索。</p>'
    : ''

  const stateLine = input.lastSuccessAt
    ? '上次成功收集 ' + escapeHtml(String(input.lastSuccessAt).replace('T', ' ').slice(0, 19)) + ' UTC'
    : '尚无成功收集记录'

  const winRaw = Number(input.windowDays)
  const windowDays = Number.isFinite(winRaw) ? winRaw : 30
  const esc = escapeHtml
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>HN 热帖档案 · ' + esc(span) + '</title>',
    '<style>',
    STYLE,
    '</style>',
    '</head>',
    '<body>',
    '<div class="wrap">',
    '<header>',
    '  <h1>HN 热帖档案</h1>',
    '  <p class="sub">生成于 ' + esc(input.generatedAt) + ' · ' + stateLine + ' · 收录区间 ' + esc(span) + '</p>',
    '</header>',
    '<div class="stats">',
    '  <span class="stat">档案 <b>' + esc(items.length) + '</b> 条</span>',
    '  <span class="stat">已打标 <b>' + esc(tagged) + '</b></span>',
    '  <span class="stat">待打标 <b>' + esc(pending) + '</b></span>',
    '  <span class="stat">重复链接 <b>' + esc(dupes) + '</b></span>',
    coldCount > 0 ? '  <span class="stat">冷档 <b>' + esc(coldCount) + '</b></span>' : '',
    '  <span class="stat">当前显示 <b id="shown">' + esc(sorted.length) + '</b></span>',
    '</div>',
    '<div class="controls">',
    '  <input id="q" type="search" placeholder="搜索标题、简介、标签、作者…" aria-label="搜索">',
    '  <select id="win" aria-label="时间窗">',
    '    <option value="30"' + (windowDays === 30 ? ' selected' : '') + '>近 30 天</option>',
    '    <option value="90"' + (windowDays === 90 ? ' selected' : '') + '>近 90 天</option>',
    '    <option value="0"' + (windowDays === 0 ? ' selected' : '') + '>全部历史</option>',
    '  </select>',
    '  <select id="sort" aria-label="排序">',
    '    <option value="score">按分数</option>',
    '    <option value="time">按发帖时间</option>',
    '    <option value="points">按 points</option>',
    '    <option value="comments">按评论数</option>',
    '  </select>',
    '</div>',
    '<div class="chips">',
    chips,
    '</div>',
    limitHtml,
    '<main id="list">',
    cardsHtml,
    '</main>',
    '<p class="empty" id="filtered-empty" hidden>没有符合条件的帖子。</p>',
    '<footer>',
    '  数据来自 <a href="https://news.ycombinator.com/" target="_blank" rel="noopener noreferrer">Hacker News</a> 的 Algolia 接口，',
    '  分数由 <code>collect.mjs</code> 按重力公式算出，标签与简介由 agent 标注。',
    '  档案本体：<code>archive.jsonl</code>。',
    '</footer>',
    '</div>',
    '<script>',
    SCRIPT,
    '</script>',
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

/** 原子写：先写同目录临时文件再 rename，读方看不到半截页面。 */
async function writeAtomic(filePath, body) {
  const dir = join(filePath, '..')
  await mkdir(dir, { recursive: true })
  const tmpPath = join(dir, '.index.html.tmp.' + process.pid)
  try {
    await writeFile(tmpPath, body, 'utf8')
    await rename(tmpPath, filePath)
  } catch (err) {
    try { await unlink(tmpPath) } catch { /* 忽略清理失败 */ }
    throw err
  }
}

/**
 * 读档案 → 渲染 → 落 index.html。只读档案，绝不改动 archive.jsonl。
 *
 * @param {{ out?: string, now?: string, help?: boolean, includeCold?: boolean, maxCards?: number, stdout?: Function, stderr?: Function }} opts
 */
export async function runRender(opts = {}) {
  const out = opts.out ?? 'docs/hackernews'
  const nowMs = opts.now ? Date.parse(opts.now) : Date.now()
  const stdout = opts.stdout ?? ((s) => process.stdout.write(s + '\n'))
  const stderr = opts.stderr ?? ((s) => process.stderr.write(s + '\n'))

  if (opts.help === true) {
    stdout('用法：node render.mjs --out <档案目录>\n\n' +
      '  --out <dir>   档案目录（默认 docs/hackernews）；读取 archive.jsonl，写出 index.html\n' +
      '  --include-cold  一并渲染 archive-cold.jsonl（卡片带「冷档」标记）\n' +
      '  --max-cards <n> 只渲染分数最高的 n 条（默认 0 = 全部；大档案建议 500–1000）\n' +
      '  --window <30d|90d|all>  页面默认时间窗（默认 30d；--include-cold 时默认 all）\n' +
      '  --help        打印本说明')
    return { exitCode: 0, path: null, total: 0, corruptLines: 0, coldCount: 0 }
  }

  if (!Number.isFinite(nowMs)) {
    stderr('[error] --now 无法解析')
    return { exitCode: 1, path: null, total: 0, corruptLines: 0 }
  }

  const { records, corruptLines } = await readArchive(join(out, 'archive.jsonl'))
  let coldCount = 0
  let corrupt = corruptLines
  if (opts.includeCold === true) {
    const cold = await readArchive(join(out, 'archive-cold.jsonl'))
    coldCount = cold.records.size
    corrupt += cold.corruptLines
    for (const [id, record] of cold.records) {
      if (!records.has(id)) records.set(id, { ...record, __cold: true })
    }
  }
  const state = await readState(join(out, '.state.json'))
  // 冷档条目的 first_seen 都很老，默认 30 天窗会把它们全隐藏；没显式给 --window 时放宽到全部历史。
  const windowDays = opts.windowExplicit === true
    ? opts.windowDays
    : (opts.includeCold ? 0 : (opts.windowDays ?? 30))
  const html = renderHtml({
    items: [...records.values()],
    generatedAt: new Date(nowMs).toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
    lastSuccessAt: state?.last_success_at ?? null,
    windowDays,
    maxCards: opts.maxCards ?? 0,
  })

  const path = join(out, 'index.html')
  await writeAtomic(path, html)

  const note = corrupt > 0 ? '（跳过 ' + corrupt + ' 行损坏记录）' : ''
  const coldNote = coldCount > 0 ? '（含冷档 ' + coldCount + ' 条）' : ''
  const limitNote = Number(opts.maxCards ?? 0) > 0 && records.size > Number(opts.maxCards)
    ? '（仅前 ' + Number(opts.maxCards) + ' 条）' : ''
  stdout('[render] ' + records.size + ' 条' + coldNote + limitNote + ' → ' + path + note)
  return { exitCode: 0, path, total: records.size, corruptLines: corrupt, coldCount }
}

// ── CLI 入口 ────────────────────────────────────────────────────────────────

/** 30d / 90d / all（或 0）→ 天数；0 表示不限。 */
export function parseWindow(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw === 'all' || raw === '0') return 0
  const m = /^(\d+)d?$/.exec(raw)
  if (!m) throw new Error('无法解析 --window: ' + value)
  return Number(m[1])
}

export function parseArgs(argv) {
  const out = { out: 'docs/hackernews', help: false, windowDays: 30, windowExplicit: false, includeCold: false, maxCards: 0 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(a + ' 缺少取值')
      return v
    }
    switch (a) {
      case '--out': out.out = next(); break
      case '--window': out.windowDays = parseWindow(next()); out.windowExplicit = true; break
      case '--include-cold': out.includeCold = true; break
      case '--max-cards': out.maxCards = Number(next()); break
      case '--help': out.help = true; break
      default: throw new Error('未知参数: ' + a)
    }
  }
  return out
}

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (err) {
    process.stderr.write('[error] ' + err.message + '\n')
    process.exit(2)
  }
  const result = await runRender(args)
  process.exit(result.exitCode)
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) await main()

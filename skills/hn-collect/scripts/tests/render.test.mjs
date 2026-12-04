import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { escapeHtml, safeUrl, buildCards, tagCounts, renderHtml, runRender, parseArgs } from '../render.mjs'

const NOW = '2026-10-22T07:00:00Z'

const rows = [
  {
    id: '1', title: 'Safe <story>', url: 'https://example.com/a?x=1&y=2', url_key: 'example.com/a',
    hn_url: 'https://news.ycombinator.com/item?id=1', duplicate_of: null, author: 'alice',
    points: 500, comments: 100, created_at: '2026-10-21T10:00:00.000Z',
    first_seen: '2026-10-21T10:00:00.000Z', last_seen: '2026-10-22T00:00:00.000Z',
    observations: 1, score: 12.34, signals: {}, tag_status: 'tagged',
    tags: ['security', 'infra'], note: '坏字符 " & <b> 都要转义',
  },
  {
    id: '2', title: 'No tags', url: 'javascript:alert(1)', url_key: 'bad',
    hn_url: 'https://news.ycombinator.com/item?id=2', duplicate_of: '1', author: 'bob',
    points: 10, comments: 1, created_at: '2026-10-20T10:00:00.000Z',
    first_seen: '2026-10-20T10:00:00.000Z', last_seen: '2026-10-22T00:00:00.000Z',
    observations: 1, score: 1.5, signals: {}, tag_status: 'pending', tags: [], note: '',
  },
]

async function archiveDir(items = rows) {
  const dir = await mkdtemp(join(tmpdir(), 'hn-render-'))
  await writeFile(join(dir, 'archive.jsonl'), items.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  return dir
}

// ── 纯函数 ────────────────────────────────────────────────────────────────

test('escapeHtml 转义五个危险字符', () => {
  const input = '<a href="x">&' + String.fromCharCode(39)
  assert.equal(escapeHtml(input), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;')
  assert.equal(escapeHtml(null), '')
  assert.equal(escapeHtml(123), '123')
})

test('safeUrl 只放行 http(s)', () => {
  assert.equal(safeUrl('https://example.com/a'), 'https://example.com/a')
  assert.equal(safeUrl('http://example.com'), 'http://example.com/')
  assert.equal(safeUrl('javascript:alert(1)'), null)
  assert.equal(safeUrl('data:text/html,<script>'), null)
  assert.equal(safeUrl('vbscript:msgbox'), null)
  assert.equal(safeUrl('not a url'), null)
  assert.equal(safeUrl(''), null)
  assert.equal(safeUrl(null), null)
})

test('buildCards 转义标题与 note，不给 javascript: 生成可点击链接', () => {
  const html = buildCards(rows)
  assert.ok(!html.includes('<story>'), '标题里的尖括号必须被转义')
  assert.ok(html.includes('Safe &lt;story&gt;'))
  assert.ok(html.includes('坏字符 &quot; &amp; &lt;b&gt; 都要转义'))
  assert.ok(!/href="javascript:/i.test(html), 'javascript: 不能进 href')
  assert.ok(html.includes('x=1&amp;y=2'), 'URL 里的 & 也要转义')
  assert.ok(html.includes('重复'), 'duplicate_of 非空要标重复')
  assert.ok(html.includes('未打标'), 'tags 为空要有占位')
})

test('buildCards 的 data-* 属性同样转义', () => {
  const html = buildCards(rows)
  const attr = /data-text="([^"]*)"/.exec(html)
  assert.ok(attr, 'data-text 属性应存在')
  assert.ok(!attr[1].includes('<'), 'data-text 里不能残留裸尖括号')
})

test('tagCounts 按出现次数降序', () => {
  const counts = tagCounts([
    { tags: ['ai', 'infra'] },
    { tags: ['ai'] },
    { tags: [] },
    { tags: ['security'] },
  ])
  assert.deepEqual(counts[0], ['ai', 2])
  assert.deepEqual(counts.slice(1).map(([t]) => t).sort(), ['infra', 'security'])
})

test('renderHtml 空档案给出提示而不是白屏', () => {
  const html = renderHtml({ items: [], generatedAt: '2026-10-22 00:00:00 UTC', lastSuccessAt: null })
  assert.ok(html.includes('档案还是空的'))
  assert.ok(html.includes('尚无成功收集记录'))
  assert.ok(html.startsWith('<!doctype html>'))
})

test('renderHtml 按分数降序排列卡片', () => {
  const html = renderHtml({ items: rows, generatedAt: '2026-10-22 00:00:00 UTC', lastSuccessAt: null })
  assert.ok(html.indexOf('s-1') < html.indexOf('s-2'))
})

test('renderHtml 不引用任何外部资源', () => {
  const html = renderHtml({ items: rows, generatedAt: '2026-10-22 00:00:00 UTC', lastSuccessAt: null })
  const external = html.match(/<(?:script|link|img)[^>]+(?:src|href)="(?:https?:)?\/\//gi) ?? []
  assert.equal(external.length, 0, '除了锚点 <a>，不应有外部资源引用')
})

// ── 落盘 ──────────────────────────────────────────────────────────────────

test('runRender 写出 index.html 且不动 archive.jsonl', async () => {
  const dir = await archiveDir()
  const before = await readFile(join(dir, 'archive.jsonl'), 'utf8')
  const r = await runRender({ out: dir, now: NOW, stdout: () => {} })
  assert.equal(r.exitCode, 0)
  assert.equal(r.total, 2)

  const html = await readFile(join(dir, 'index.html'), 'utf8')
  assert.ok(html.includes('Safe &lt;story&gt;'))
  assert.equal(await readFile(join(dir, 'archive.jsonl'), 'utf8'), before, '档案必须原样不动')
  await rm(dir, { recursive: true, force: true })
})

test('runRender 不留下临时文件', async () => {
  const dir = await archiveDir()
  await runRender({ out: dir, now: NOW, stdout: () => {} })
  const files = (await readdir(dir)).sort()
  assert.deepEqual(files, ['archive.jsonl', 'index.html'])
  await rm(dir, { recursive: true, force: true })
})

test('档案不存在时也能跑：生成空页而不是报错', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hn-render-empty-'))
  const r = await runRender({ out: dir, now: NOW, stdout: () => {} })
  assert.equal(r.exitCode, 0)
  assert.equal(r.total, 0)
  const html = await readFile(join(dir, 'index.html'), 'utf8')
  assert.ok(html.includes('档案还是空的'))
  await rm(dir, { recursive: true, force: true })
})

test('重复运行覆盖同一个 index.html，不叠加', async () => {
  const dir = await archiveDir()
  await runRender({ out: dir, now: NOW, stdout: () => {} })
  await runRender({ out: dir, now: NOW, stdout: () => {} })
  const html = await readFile(join(dir, 'index.html'), 'utf8')
  assert.equal(html.match(/<article class="card"/g).length, 2)
  await rm(dir, { recursive: true, force: true })
})

test('卡片带 data-seen，页面有默认 30 天的时间窗选择器', () => {
  const html = renderHtml({ items: rows, generatedAt: '2026-10-22 00:00:00 UTC', lastSuccessAt: null })
  assert.ok(html.includes('id="win"'), '时间窗选择器应存在')
  assert.ok(html.includes('value="30" selected'), '默认选中近 30 天')
  assert.ok(html.includes('全部历史'))
  assert.ok(/data-seen="2026-10-21T10:00:00.000Z"/.test(html), 'data-seen 取 first_seen')
})

test('--window 解析：all / 90d / 缺省', () => {
  assert.equal(parseArgs(['--out', 'x', '--window', 'all']).windowDays, 0)
  assert.equal(parseArgs(['--out', 'x', '--window', '90d']).windowDays, 90)
  assert.equal(parseArgs(['--out', 'x']).windowDays, 30)
  assert.throws(() => parseArgs(['--window', 'soon']))
})

test('buildCards 只给冷档记录加「冷档」标记', () => {
  const hotHtml = buildCards(rows)
  assert.ok(!hotHtml.includes('冷档'))
  const coldHtml = buildCards([{ ...rows[0], id: '9', title: 'Cold story', __cold: true }])
  assert.ok(coldHtml.includes('Cold story'))
  assert.ok(coldHtml.includes('冷档'))
})

test('--include-cold 渲染冷档，默认不渲染', async () => {
  const dir = await archiveDir()
  const cold = { ...rows[0], id: '9', title: 'Cold story' }
  await writeFile(join(dir, 'archive-cold.jsonl'), JSON.stringify(cold) + '\n', 'utf8')
  const r = await runRender({ out: dir, now: NOW, includeCold: true, stdout: () => {} })
  assert.equal(r.coldCount, 1)
  const html = await readFile(join(dir, 'index.html'), 'utf8')
  assert.ok(html.includes('Cold story'))
  assert.ok(html.includes('冷档'))
  assert.ok(html.includes('value="0" selected'), 'include-cold 未指定 window 时默认全部历史')
  const r3 = await runRender({ out: dir, now: NOW, includeCold: true, windowDays: 90, windowExplicit: true, stdout: () => {} })
  assert.equal(r3.exitCode, 0)
  const html3 = await readFile(join(dir, 'index.html'), 'utf8')
  assert.ok(html3.includes('value="90" selected'), '显式 --window 应覆盖默认值')
  const r2 = await runRender({ out: dir, now: NOW, stdout: () => {} })
  assert.equal(r2.coldCount, 0)
  const html2 = await readFile(join(dir, 'index.html'), 'utf8')
  assert.ok(!html2.includes('Cold story'), '默认页面不应出现冷档')
  await rm(dir, { recursive: true, force: true })
})

test('--max-cards 只渲染前 N 条并给出提示', async () => {
  const dir = await archiveDir()
  await runRender({ out: dir, now: NOW, maxCards: 1, stdout: () => {} })
  const html = await readFile(join(dir, 'index.html'), 'utf8')
  assert.equal((html.match(/<article class="card"/g) || []).length, 1)
  assert.ok(html.includes('只显示分数最高的 1 条（共 2 条）'))
  await rm(dir, { recursive: true, force: true })
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runQuery, parseArgs } from '../query.mjs'

const NOW = '2026-10-22T07:00:00Z'

const rows = [
  { id: '1', title: 'Security thing', url_key: 'a.com/s', hn_url: 'https://news.ycombinator.com/item?id=1', points: 500, comments: 100, score: 30, last_seen: '2026-10-22T06:00:00.000Z', tag_status: 'tagged', tags: ['security'], note: 'n1' },
  { id: '2', title: 'AI thing', url_key: 'a.com/ai', hn_url: 'https://news.ycombinator.com/item?id=2', points: 300, comments: 20, score: 20, last_seen: '2026-10-22T05:00:00.000Z', tag_status: 'tagged', tags: ['ai'], note: 'n2' },
  { id: '3', title: 'Pending thing', url_key: 'a.com/p', hn_url: 'https://news.ycombinator.com/item?id=3', points: 100, comments: 5, score: 10, last_seen: '2026-10-22T04:00:00.000Z', tag_status: 'pending', tags: [], note: '' },
  { id: '4', title: 'Old security', url_key: 'a.com/old', hn_url: 'https://news.ycombinator.com/item?id=4', points: 50, comments: 1, score: 0.1, last_seen: '2026-10-01T00:00:00.000Z', tag_status: 'tagged', tags: ['security'], note: 'old' },
]

async function archiveDir() {
  const dir = await mkdtemp(join(tmpdir(), 'hn-query-'))
  await writeFile(join(dir, 'archive.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  return dir
}

const run = (dir, extra = {}) => runQuery({ out: dir, now: NOW, top: 20, stdout: () => {}, ...extra })

test('无参数时按 last_seen 降序取最近 20 条', async () => {
  const dir = await archiveDir()
  const r = await run(dir)
  assert.equal(r.exitCode, 0)
  assert.deepEqual(r.items.map((i) => i.id), ['1', '2', '3', '4'])
  await rm(dir, { recursive: true, force: true })
})

test('--tag 只返回该标签，pending 不混进来', async () => {
  const dir = await archiveDir()
  const r = await run(dir, { tag: 'security' })
  assert.deepEqual(r.items.map((i) => i.id), ['1', '4'])
  await rm(dir, { recursive: true, force: true })
})

test('--q 在标题、URL、备注里做不区分大小写的子串匹配', async () => {
  const dir = await archiveDir()
  const byTitle = await run(dir, { q: 'security' })
  assert.deepEqual(byTitle.items.map((i) => i.id), ['1', '4'])
  const byUrl = await run(dir, { q: 'A.COM/AI' })
  assert.deepEqual(byUrl.items.map((i) => i.id), ['2'])
  const byNote = await run(dir, { q: 'n2' })
  assert.deepEqual(byNote.items.map((i) => i.id), ['2'])
  await rm(dir, { recursive: true, force: true })
})

test('--since 过滤时间窗口', async () => {
  const dir = await archiveDir()
  const r = await run(dir, { since: '7d' })
  assert.deepEqual(r.items.map((i) => i.id), ['1', '2', '3'])
  await rm(dir, { recursive: true, force: true })
})

test('--top 限制条数', async () => {
  const dir = await archiveDir()
  const r = await run(dir, { top: 2 })
  assert.equal(r.items.length, 2)
  await rm(dir, { recursive: true, force: true })
})

test('--json 输出是合法数组', async () => {
  const dir = await archiveDir()
  const out = []
  const r = await run(dir, { json: true, stdout: (s) => out.push(s) })
  const parsed = JSON.parse(out.join('\n'))
  assert.ok(Array.isArray(parsed))
  assert.equal(parsed.length, 4)
  await rm(dir, { recursive: true, force: true })
})

test('空结果不算错误', async () => {
  const dir = await archiveDir()
  const out = []
  const r = await run(dir, { tag: 'hardware', stdout: (s) => out.push(s) })
  assert.equal(r.exitCode, 0)
  assert.deepEqual(r.items, [])
  assert.match(out.join('\n'), /无结果/)
  await rm(dir, { recursive: true, force: true })
})

test('档案不存在时返回空且退出码 0', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hn-query-empty-'))
  const r = await run(dir)
  assert.equal(r.exitCode, 0)
  assert.deepEqual(r.items, [])
  await rm(dir, { recursive: true, force: true })
})

test('--min-gravity 过滤低分条目', async () => {
  const dir = await archiveDir()
  const r = await run(dir, { minGravity: 15 })
  assert.deepEqual(r.items.map((i) => i.id), ['1', '2'])
  await rm(dir, { recursive: true, force: true })
})
test('中文表头对齐：列宽按显示宽度算，不按字符数', async () => {
  const dir = await archiveDir()
  const out = []
  await run(dir, { stdout: (s) => out.push(s) })
  const lines = out.join('\n').split('\n').filter((l) => l.trim() !== '')
  const header = lines[0]
  const sep = lines[1]
  // 分隔线每段的长度必须等于对应表头的显示宽度
  const segs = sep.split('  ')
  assert.ok(segs.length >= 2)
  assert.equal(segs[0].length, 4, '「分数」占 4 列')
  await rm(dir, { recursive: true, force: true })
})
test('--help 打印参数说明', async () => {
  const dir = await archiveDir()
  const out = []
  const r = await run(dir, { help: true, stdout: (s) => out.push(s) })
  assert.equal(r.exitCode, 0)
  const text = out.join('\n')
  assert.match(text, /--tag/)
  assert.match(text, /--q/)
  assert.match(text, /--since/)
  assert.match(text, /--json/)
  assert.match(text, /--all/)
  await rm(dir, { recursive: true, force: true })
})

test('默认只看最近 30 天，--all 才检索全部历史', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hn-query-window-'))
  const old = { ...rows[0], id: '9', title: 'Very old', last_seen: '2026-08-01T00:00:00.000Z' }
  await writeFile(join(dir, 'archive.jsonl'), [rows[0], old].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  const def = await runQuery({ out: dir, now: NOW, stdout: () => {} })
  assert.deepEqual(def.items.map((i) => i.id), ['1'], '默认窗口应把 82 天前的条目挡掉')
  const all = await runQuery({ out: dir, now: NOW, all: true, stdout: () => {} })
  assert.deepEqual(all.items.map((i) => i.id), ['1', '9'])
  await rm(dir, { recursive: true, force: true })
})

test('--all 检索热档+冷档；默认不搜冷档', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hn-query-cold-'))
  await writeFile(join(dir, 'archive.jsonl'), JSON.stringify(rows[0]) + '\n', 'utf8')
  const cold = { ...rows[1], id: '99', title: 'Cold Cloudflare', last_seen: '2026-06-01T00:00:00.000Z' }
  await writeFile(join(dir, 'archive-cold.jsonl'), JSON.stringify(cold) + '\n', 'utf8')
  const hotOnly = await runQuery({ out: dir, now: NOW, stdout: () => {} })
  assert.deepEqual(hotOnly.items.map((i) => i.id), ['1'], '默认窗口不搜冷档')
  const all = await runQuery({ out: dir, now: NOW, all: true, stdout: () => {} })
  assert.deepEqual(all.items.map((i) => i.id).sort(), ['1', '99'], '--all 应含冷档')
  const inc = await runQuery({ out: dir, now: NOW, since: '365d', includeCold: true, stdout: () => {} })
  assert.deepEqual(inc.items.map((i) => i.id).sort(), ['1', '99'], '--include-cold 在窗口内也含冷档')
  await rm(dir, { recursive: true, force: true })
})

test('--min-score 过滤低分，--min-gravity 旧名仍可用', async () => {
  const dir = await archiveDir()
  const byScore = await run(dir, { minScore: 15 })
  assert.deepEqual(byScore.items.map((i) => i.id), ['1', '2'])
  const byLegacy = await run(dir, { minGravity: 15 })
  assert.deepEqual(byLegacy.items.map((i) => i.id), ['1', '2'])
  const parsed = parseArgs(['--min-gravity', '9'])
  assert.equal(parsed.minScore, 9)
  assert.equal(parsed.legacyMinGravity, true)
  await rm(dir, { recursive: true, force: true })
})

test('多标签：默认任一命中，--tag-mode and 要求全中', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hn-query-tags-'))
  const extra = { ...rows[0], id: '5', title: 'Both tags', tags: ['security', 'ai'], score: 25, last_seen: '2026-10-22T03:00:00.000Z' }
  await writeFile(join(dir, 'archive.jsonl'), [...rows, extra].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  const or = await run(dir, { tags: ['security', 'ai'] })
  assert.deepEqual(or.items.map((i) => i.id), ['1', '2', '5', '4'])
  const and = await run(dir, { tags: ['security', 'ai'], tagMode: 'and' })
  assert.deepEqual(and.items.map((i) => i.id), ['5'])
  await rm(dir, { recursive: true, force: true })
})

test('--sort 与 --count', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hn-query-sort-'))
  const extra = { ...rows[0], id: '5', title: 'New low score', score: 5, points: 5, last_seen: '2026-10-22T06:30:00.000Z' }
  await writeFile(join(dir, 'archive.jsonl'), [...rows, extra].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  const seen = await run(dir)
  assert.deepEqual(seen.items.map((i) => i.id), ['5', '1', '2', '3', '4'])
  const byScore = await run(dir, { sort: 'score' })
  assert.deepEqual(byScore.items.map((i) => i.id), ['1', '2', '3', '5', '4'])
  const counted = await run(dir, { count: true, top: 2 })
  assert.equal(counted.count, 5, '--count 不受 --top 影响')
  assert.equal(parseArgs(['--tag', 'ai', '--tag', 'security']).tags.length, 2)
  assert.throws(() => parseArgs(['--sort', 'nope']))
  await rm(dir, { recursive: true, force: true })
})

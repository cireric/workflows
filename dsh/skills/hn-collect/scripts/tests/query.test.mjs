import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runQuery } from '../query.mjs'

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

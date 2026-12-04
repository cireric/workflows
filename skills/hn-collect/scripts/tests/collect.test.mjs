import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCollect, buildNumericFilters } from '../collect.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(HERE, '..', 'fixtures')
const NOW = '2026-10-22T07:00:00Z'
const NOW_MS = Date.parse(NOW)

async function tmp() { return await mkdtemp(join(tmpdir(), 'hn-collect-')) }

const run = (out, extra = {}) => runCollect({
  out,
  now: NOW,
  fixture: FIXTURES,
  top: 20,
  minGravity: 0.2,
  lateReserve: 4,
  window: 48,
  freshWindow: 0,          // fixture 只覆盖 48h 窗口
  freshPts: 0,
  skipGapCheck: false,
  minInterval: 0,
  maxPages: null,
  stdout: () => {},
  stderr: () => {},
  ...extra,
})

test('首次运行生成 archive / new.json / .state.json', async () => {
  const dir = await tmp()
  const r = await run(dir)
  assert.equal(r.exitCode, 0)
  const files = (await readdir(dir)).sort()
  assert.deepEqual(files, ['.state.json', 'archive.jsonl', 'index.html', 'new.json'])
  const archive = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n')
  assert.ok(archive.length > 0)
  const state = JSON.parse(await readFile(join(dir, '.state.json'), 'utf8'))
  assert.equal(state.last_success_at, new Date(NOW_MS).toISOString())
  await rm(dir, { recursive: true, force: true })
})

test('同一 now 再跑不新增条目（幂等）', async () => {
  const dir = await tmp()
  await run(dir)
  const before = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').length
  const r2 = await run(dir)
  assert.equal(r2.exitCode, 0)
  const after = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').length
  assert.equal(after, before)
  assert.equal(r2.summary.added, 0)
  await rm(dir, { recursive: true, force: true })
})

test('分页完整性：两页都拉，nbPages=2 时 6 条候选全部进入', async () => {
  const dir = await tmp()
  const r = await run(dir)
  assert.equal(r.stats.fetched, 6)
  await rm(dir, { recursive: true, force: true })
})

test('--max-pages 1 时告警写明丢弃条数', async () => {
  const dir = await tmp()
  const errs = []
  const r = await run(dir, { maxPages: 1, stderr: (s) => errs.push(s) })
  assert.equal(r.exitCode, 0)
  const all = errs.join('\n')
  assert.match(all, /丢弃/)
  assert.match(all, /2/)
  await rm(dir, { recursive: true, force: true })
})

test('第 2 页 500 时整次失败，archive 不被修改', async () => {
  const dir = await tmp()
  await run(dir)
  const before = await readFile(join(dir, 'archive.jsonl'), 'utf8')
  const r = await run(dir, { fixture: join(FIXTURES, 'broken'), now: '2026-10-22T08:00:00Z' })
  assert.equal(r.exitCode, 1)
  assert.equal(await readFile(join(dir, 'archive.jsonl'), 'utf8'), before)
  await rm(dir, { recursive: true, force: true })
})

test('review.json 在失败运行后保留（打标成果不丢）', async () => {
  const dir = await tmp()
  await run(dir)
  const reviewPath = join(dir, 'review.json')
  await writeFile(reviewPath, JSON.stringify({ 101: { tags: ['ai'], note: 'x' } }), 'utf8')
  await run(dir, { fixture: join(FIXTURES, 'broken'), now: '2026-10-22T08:00:00Z' })
  const still = await readFile(reviewPath, 'utf8')
  assert.ok(still.includes('101'))
  await rm(dir, { recursive: true, force: true })
})

test('成功运行后 review.json 被合并并删除', async () => {
  const dir = await tmp()
  await run(dir)
  await writeFile(join(dir, 'review.json'), JSON.stringify({ 101: { tags: ['ai'], note: '合并我' } }), 'utf8')
  const r = await run(dir, { now: '2026-10-22T09:00:00Z' })
  assert.equal(r.exitCode, 0)
  const files = await readdir(dir)
  assert.ok(!files.includes('review.json'))
  const archive = await readFile(join(dir, 'archive.jsonl'), 'utf8')
  assert.ok(archive.includes('"tags":["ai"]'))
  await rm(dir, { recursive: true, force: true })
})

test('Ask HN（无 url）用 hn:<id> 作为 url_key', async () => {
  const dir = await tmp()
  await run(dir)
  const rows = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  const ask = rows.find((r) => r.id === '102')
  assert.equal(ask.url_key, 'hn:102')
  assert.equal(ask.duplicate_of, null)
  await rm(dir, { recursive: true, force: true })
})

test('同 url 的不同投稿标 duplicate_of，不丢弃', async () => {
  const dir = await tmp()
  await run(dir, { top: 20 })
  const rows = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  const young = rows.find((r) => r.id === '101')
  const dup = rows.find((r) => r.id === '104')
  assert.ok(dup, '重复投稿本身不能被丢弃')
  assert.equal(dup.duplicate_of, young.id)
  await rm(dir, { recursive: true, force: true })
})

test('--top 1 时只入库一条，并报告未入库条数', async () => {
  const dir = await tmp()
  const out = []
  const r = await run(dir, { top: 1, stdout: (s) => out.push(s) })
  assert.equal(r.summary.added, 1)
  assert.ok(r.summary.skipped > 0)
  assert.match(out.join('\n'), /未入库/)
  await rm(dir, { recursive: true, force: true })
})

test('距上次运行超过窗口时告警未覆盖区间', async () => {
  const dir = await tmp()
  await run(dir)
  const errs = []
  const r = await run(dir, { now: '2026-10-26T00:00:00Z', stderr: (s) => errs.push(s) })
  assert.equal(r.exitCode, 0)
  assert.match(errs.join('\n'), /未覆盖/)
  await rm(dir, { recursive: true, force: true })
})

test('--skip-gap-check 关闭漏档告警', async () => {
  const dir = await tmp()
  await run(dir)
  const errs = []
  await run(dir, { now: '2026-10-26T00:00:00Z', skipGapCheck: true, stderr: (s) => errs.push(s) })
  assert.doesNotMatch(errs.join('\n'), /未覆盖/)
  await rm(dir, { recursive: true, force: true })
})

test('损坏的档案行被跳过并计数，其余照常更新', async () => {
  const dir = await tmp()
  await run(dir)
  const file = join(dir, 'archive.jsonl')
  const text = await readFile(file, 'utf8')
  await writeFile(file, '{ broken\n' + text, 'utf8')
  const errs = []
  const r = await run(dir, { now: '2026-10-22T10:00:00Z', stderr: (s) => errs.push(s) })
  assert.equal(r.exitCode, 0)
  assert.equal(r.stats.corruptLines, 1)
  await rm(dir, { recursive: true, force: true })
})

test('--now 解析失败时退出码 1', async () => {
  const dir = await tmp()
  const r = await run(dir, { now: 'not-a-date' })
  assert.equal(r.exitCode, 1)
  await rm(dir, { recursive: true, force: true })
})

test('new.json 只含 pending 条目，按分数降序', async () => {
  const dir = await tmp()
  await run(dir)
  const pending = JSON.parse(await readFile(join(dir, 'new.json'), 'utf8'))
  assert.ok(Array.isArray(pending))
  assert.ok(pending.length > 0)
  assert.ok(pending.every((p) => p.tag_status === 'pending'))
  for (let i = 1; i < pending.length; i++) assert.ok(pending[i - 1].score >= pending[i].score)
  await rm(dir, { recursive: true, force: true })
})
test('stdout 报告过阈值 / 入库 / 未入库 / 未入库最高分', async () => {
  const dir = await tmp()
  const out = []
  const r = await run(dir, { top: 2, stdout: (s) => out.push(s) })
  const text = out.join('\n')
  assert.match(text, /过阈值 \d+ 条/)
  assert.match(text, /入库 \d+ 条/)
  assert.match(text, /未入库 \d+ 条/)
  assert.match(text, /未入库最高分/)
  assert.equal(r.summary.added, 2)
  await rm(dir, { recursive: true, force: true })
})

test('无候选通过阈值时正常退出并说明', async () => {
  const dir = await tmp()
  const out = []
  const r = await run(dir, { minGravity: 1e9, stdout: (s) => out.push(s) })
  assert.equal(r.exitCode, 0)
  assert.equal(r.summary.added, 0)
  assert.match(out.join('\n'), /过阈值 0 条/)
  await rm(dir, { recursive: true, force: true })
})
test('三个同 url_key 的条目：后两条都指向最早那条', async () => {
  const dir = await tmp()
  await run(dir)
  // 手工追加第三条同 url 的投稿（模拟下一次运行）
  const file = join(dir, 'archive.jsonl')
  const rows = (await readFile(file, 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  const young = rows.find((r) => r.id === '101')
  assert.ok(young)
  // 先伪造一条更早的记录，验证「指向 first_seen 最早」
  const earlier = { ...young, id: '100', first_seen: '2026-10-20T00:00:00.000Z', duplicate_of: null }
  // 移除 104，让它在这一轮重新入库，从而走一遍 duplicate_of 的分配逻辑
  const without104 = rows.filter((x) => x.id !== '104')
  await writeFile(file, [earlier, ...without104].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  const r2 = await run(dir, { now: '2026-10-22T11:00:00Z', top: 50 })
  assert.equal(r2.exitCode, 0)
  const after = (await readFile(file, 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  const sameKey = after.filter((x) => x.url_key === young.url_key)
  assert.ok(sameKey.length >= 2)
  const dup = sameKey.find((x) => x.id === '104')
  assert.equal(dup.duplicate_of, '100')
  await rm(dir, { recursive: true, force: true })
})

test('Ask HN 不参与 duplicate 判定（两条 Ask HN 互不指向）', async () => {
  const dir = await tmp()
  await run(dir)
  const file = join(dir, 'archive.jsonl')
  const rows = (await readFile(file, 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  const ask = rows.find((r) => r.id === '102')
  assert.ok(ask)
  rows.push({ ...ask, id: '107', url_key: 'hn:107', url: null, duplicate_of: null })
  await writeFile(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  const r2 = await run(dir, { now: '2026-10-22T12:00:00Z', top: 50 })
  assert.equal(r2.exitCode, 0)
  const after = (await readFile(file, 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(after.find((x) => x.id === '102').duplicate_of, null)
  assert.equal(after.find((x) => x.id === '107').duplicate_of, null)
  await rm(dir, { recursive: true, force: true })
})

test('迟到爆款（30h/800p）在 top 20 里被 late-reserve 保住', async () => {
  const dir = await tmp()
  const r = await run(dir, { top: 3, lateReserve: 1 })
  assert.equal(r.exitCode, 0)
  const rows = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  assert.ok(rows.some((x) => x.id === '106'), '30h/800p 的迟到爆款应被保留')
  await rm(dir, { recursive: true, force: true })
})
test('review.json 带 BOM（PowerShell 常见）也能解析', async () => {
  const dir = await tmp()
  await run(dir)
  const body = JSON.stringify({ 101: { tags: ['ai'], note: 'bom' } })
  await writeFile(join(dir, 'review.json'), '\uFEFF' + body, 'utf8')
  const r2 = await run(dir, { now: '2026-10-22T13:00:00Z' })
  assert.equal(r2.exitCode, 0)
  const archive = await readFile(join(dir, 'archive.jsonl'), 'utf8')
  assert.ok(archive.includes('"tags":["ai"]'))
  await rm(dir, { recursive: true, force: true })
})

test('档案文件带 BOM 时首行仍能解析', async () => {
  const dir = await tmp()
  await run(dir)
  const file = join(dir, 'archive.jsonl')
  const text = await readFile(file, 'utf8')
  await writeFile(file, '\uFEFF' + text, 'utf8')
  const r2 = await run(dir, { now: '2026-10-22T14:00:00Z' })
  assert.equal(r2.exitCode, 0)
  assert.equal(r2.stats.corruptLines, 0)
  await rm(dir, { recursive: true, force: true })
})
test('窗口过滤：把 --window 缩到 7h 时老帖不入库', async () => {
  const dir = await tmp()
  const r = await run(dir, { window: 7, top: 50 })
  assert.equal(r.exitCode, 0)
  const rows = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  const ids = rows.map((x) => x.id)
  assert.ok(ids.includes('101'), '5h 的帖在 7h 窗口内')
  assert.ok(!ids.includes('103'), '40h 的帖应在窗口外')
  assert.ok(!ids.includes('106'), '30h 的帖应在窗口外')
  await rm(dir, { recursive: true, force: true })
})

test('分数下限过滤：points 低于阈值的不进入候选', async () => {
  const dir = await tmp()
  const r = await run(dir, { top: 50 })
  const rows = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  assert.ok(!rows.some((x) => x.id === '105'), '4 分的噪音帖不应入库')
  await rm(dir, { recursive: true, force: true })
})
test('nbHits 超过 1000 时告警而不是静默截断', async () => {
  const dir = await tmp()
  const errs = []
  // big fixture 只有 1 页但声称 nbHits=1500 —— 模拟 Algolia 的 1000 条上限
  const r = await run(dir, { fixture: join(FIXTURES, 'big'), top: 2, stderr: (s) => errs.push(s) })
  const text = errs.join('\n')
  assert.match(text, /1000/)
  assert.match(text, /丢弃最老/)
  await rm(dir, { recursive: true, force: true })
})

test('--out 指向不存在的嵌套目录时自动创建', async () => {
  const dir = await tmp()
  const nested = join(dir, 'a', 'b', 'c')
  const r = await run(nested)
  assert.equal(r.exitCode, 0)
  const files = await readdir(nested)
  assert.ok(files.includes('archive.jsonl'))
  await rm(dir, { recursive: true, force: true })
})

test('并发：第二次运行在锁被持有时拒绝', async () => {
  const dir = await tmp()
  await run(dir)
  const { acquireLock } = await import('../lib/state.mjs')
  const held = await acquireLock(dir, { nowMs: Date.now(), pid: process.pid })
  assert.equal(held.acquired, true)
  const r2 = await run(dir, { now: '2026-10-22T15:00:00Z' })
  assert.equal(r2.exitCode, 1)
  const { releaseLock } = await import('../lib/state.mjs')
  await releaseLock(dir)
  await rm(dir, { recursive: true, force: true })
})
test('同一 now 间隔过短时只更新不新增（防同一天跑两次多收 20 条）', async () => {
  const dir = await tmp()
  await run(dir)
  const before = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').length
  const errs = []
  // 1 小时后重跑：默认 min-interval 6h，应拒绝新增
  const outs = []
  const r2 = await run(dir, { now: '2026-10-22T08:00:00Z', top: 20, minInterval: 6, stderr: (s) => errs.push(s), stdout: (s) => outs.push(s) })
  assert.equal(r2.exitCode, 0)
  assert.equal(r2.summary.added, 0)
  const after = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').length
  assert.equal(after, before)
  assert.match(errs.join('\n'), /只更新已有条目、不新增/)
  assert.match(outs.join('\n'), /间隔不足/)
  assert.doesNotMatch(outs.join('\n'), /入库 0 条 /)
  await rm(dir, { recursive: true, force: true })
})

test('--min-interval 0 可以强制收新帖（补档用）', async () => {
  const dir = await tmp()
  await run(dir, { top: 2 })   // 首轮只收 2 条，留出名额
  const r2 = await run(dir, { now: '2026-10-22T08:00:00Z', minInterval: 0, top: 20 })
  assert.equal(r2.exitCode, 0)
  assert.ok(r2.summary.added > 0, '关掉保护后应能继续新增')
  await rm(dir, { recursive: true, force: true })
})

test('间隔超过下限时正常新增', async () => {
  const dir = await tmp()
  await run(dir, { top: 2 })
  const r2 = await run(dir, { now: '2026-10-22T15:00:00Z', top: 20, minInterval: 6 })
  assert.equal(r2.exitCode, 0)
  assert.ok(r2.summary.added > 0)
  await rm(dir, { recursive: true, force: true })
})
test('--help 打印可用的参数清单并以 0 退出', async () => {
  const out = []
  const { runCli } = await import('../collect.mjs')
  const code = await runCli(['--help'], { stdout: (s) => out.push(s), stderr: () => {} })
  assert.equal(code, 0)
  const text = out.join('\n')
  assert.match(text, /--out/)
  assert.match(text, /--top/)
  assert.match(text, /--min-gravity/)
  assert.match(text, /--min-interval/)
})

test('未知参数返回退出码 2', async () => {
  const { runCli } = await import('../collect.mjs')
  const errs = []
  const code = await runCli(['--nope'], { stdout: () => {}, stderr: (s) => errs.push(s) })
  assert.equal(code, 2)
  assert.match(errs.join('\n'), /未知参数/)
})

test('网络查询带窗口上下界：过去的 --now 不会把最新帖混进来', () => {
  // 只给下界时，Algolia 会返回「窗口起点至今」的最新 1000 条，补档区间被挤掉。
  const filters = buildNumericFilters(1000000, 72, 3)
  assert.equal(filters, 'created_at_i>740800,created_at_i<1000000,points>3')
})

test('--merge-only 合并标签、删 review、不写 state、不联网', async () => {
  const dir = await tmp()
  await run(dir)
  const stateBefore = await readFile(join(dir, '.state.json'), 'utf8')
  const rows = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse)
  const target = rows.find((r) => r.tag_status === 'pending')
  assert.ok(target, '应有 pending 条目')
  await writeFile(join(dir, 'review.json'), JSON.stringify({ [target.id]: { tags: ['ai'], note: 'merge-only 测试' } }), 'utf8')
  const r = await runCollect({
    out: dir, now: NOW, mergeOnly: true, fixture: join(dir, 'NO_SUCH_FIXTURE'),
    top: 20, minGravity: 0.2, lateReserve: 4, window: 48, freshWindow: 0, freshPts: 0,
    skipGapCheck: false, minInterval: 0, maxPages: null, stdout: () => {}, stderr: () => {},
  })
  assert.equal(r.exitCode, 0, '不应因缺少 fixture 失败——说明根本没联网取数')
  const after = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse)
  const merged = after.find((x) => x.id === target.id)
  assert.equal(merged.tag_status, 'tagged')
  assert.deepEqual(merged.tags, ['ai'])
  assert.equal(merged.note, 'merge-only 测试')
  assert.equal(await readFile(join(dir, '.state.json'), 'utf8'), stateBefore, 'state 不应被改写')
  const files = await readdir(dir)
  assert.ok(!files.includes('review.json'), 'review.json 应被删除')
  assert.ok(!files.includes('.lock'), '锁应释放')
  assert.equal(r.summary.pending, after.filter((x) => x.tag_status === 'pending').length)
  await rm(dir, { recursive: true, force: true })
})

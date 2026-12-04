import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readState, writeState, acquireLock, releaseLock, touchLock } from '../lib/state.mjs'

async function tmp() { return await mkdtemp(join(tmpdir(), 'hn-state-')) }

test('无状态文件返回 null', async () => {
  const dir = await tmp()
  assert.equal(await readState(join(dir, '.state.json')), null)
  await rm(dir, { recursive: true, force: true })
})

test('损坏的状态文件按首轮处理（返回 null）', async () => {
  const dir = await tmp()
  const file = join(dir, '.state.json')
  await writeFile(file, '{ broken', 'utf8')
  assert.equal(await readState(file), null)
  await rm(dir, { recursive: true, force: true })
})

test('写入后能读回 last_success_at 与 schema_version', async () => {
  const dir = await tmp()
  const file = join(dir, '.state.json')
  await writeState(file, { last_success_at: '2026-10-22T07:00:00.000Z', schema_version: 2 })
  const back = await readState(file)
  assert.equal(back.last_success_at, '2026-10-22T07:00:00.000Z')
  assert.equal(back.schema_version, 2)
  await rm(dir, { recursive: true, force: true })
})

test('同一进程重复获取锁第二次失败', async () => {
  const dir = await tmp()
  const first = await acquireLock(dir, { nowMs: Date.now(), pid: process.pid })
  assert.equal(first.acquired, true)
  const second = await acquireLock(dir, { nowMs: Date.now(), pid: process.pid })
  assert.equal(second.acquired, false)
  await releaseLock(dir)
  await rm(dir, { recursive: true, force: true })
})

test('锁内 pid 已不存在时可接管并标记 stale', async () => {
  const dir = await tmp()
  await writeFile(join(dir, '.lock'), JSON.stringify({ pid: 999999, startedAt: Date.now(), host: 'x' }), 'utf8')
  const got = await acquireLock(dir, { nowMs: Date.now(), pid: process.pid })
  assert.equal(got.acquired, true)
  assert.equal(got.stale, true)
  await releaseLock(dir)
  await rm(dir, { recursive: true, force: true })
})

test('锁超过 10 分钟视为陈旧', async () => {
  const dir = await tmp()
  const old = Date.now() - 11 * 60 * 1000
  await writeFile(join(dir, '.lock'), JSON.stringify({ pid: process.pid, startedAt: old, host: 'x' }), 'utf8')
  const got = await acquireLock(dir, { nowMs: Date.now(), pid: process.pid })
  assert.equal(got.acquired, true)
  assert.equal(got.stale, true)
  await releaseLock(dir)
  await rm(dir, { recursive: true, force: true })
})

test('释放锁后可以再次获取', async () => {
  const dir = await tmp()
  await acquireLock(dir, { nowMs: Date.now(), pid: process.pid })
  await releaseLock(dir)
  const again = await acquireLock(dir, { nowMs: Date.now(), pid: process.pid })
  assert.equal(again.acquired, true)
  await releaseLock(dir)
  await rm(dir, { recursive: true, force: true })
})

test('锁文件里记录了 pid 与启动时间', async () => {
  const dir = await tmp()
  await acquireLock(dir, { nowMs: 1_700_000_000_000, pid: 4242 })
  const raw = JSON.parse(await readFile(join(dir, '.lock'), 'utf8'))
  assert.equal(raw.pid, 4242)
  assert.equal(raw.startedAt, 1_700_000_000_000)
  await releaseLock(dir)
  await rm(dir, { recursive: true, force: true })
})

test('心跳会推迟锁的 stale 判定', async () => {
  const dir = await tmp()
  const t0 = 1700000000000
  assert.equal((await acquireLock(dir, { nowMs: t0, pid: process.pid })).acquired, true)
  assert.equal(await touchLock(dir, { nowMs: t0 + 9 * 60 * 1000 }), true)
  const blocked = await acquireLock(dir, { nowMs: t0 + 15 * 60 * 1000, pid: process.pid })
  assert.equal(blocked.acquired, false, '距心跳 6 分钟，不应被抢')
  const taken = await acquireLock(dir, { nowMs: t0 + 20 * 60 * 1000, pid: process.pid })
  assert.equal(taken.acquired, true, '距心跳 11 分钟，应视为陈旧')
  assert.equal(taken.stale, true)
  await releaseLock(dir)
  await rm(dir, { recursive: true, force: true })
})

import { readFile, writeFile, unlink, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const LOCK_STALE_MS = 10 * 60 * 1000
const SCHEMA_VERSION = 2

/** 长任务定期刷新 .lock 的心跳，避免被下一个进程误判为陈旧。 */
export async function touchLock(dir, { nowMs }) {
  const file = join(dir, '.lock')
  let holder
  try {
    holder = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return false
  }
  if (!holder || !Number.isFinite(holder.startedAt)) return false
  await writeFile(file, JSON.stringify({ ...holder, heartbeatAt: nowMs }), 'utf8')
  return true
}

/** @param {string} filePath */
export async function readState(filePath) {
  let text
  try {
    text = await readFile(filePath, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null // 损坏的状态文件按首轮处理（设计 §10）
  }
}

/** @param {string} filePath @param {{ last_success_at: string, schema_version?: number }} state */
export async function writeState(filePath, state) {
  await mkdir(join(filePath, '..'), { recursive: true })
  await writeFile(filePath, JSON.stringify({ schema_version: SCHEMA_VERSION, ...state }), 'utf8')
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM 说明进程存在但当前用户无权发信号 —— 视为存活，不能抢锁
    return err.code === 'EPERM'
  }
}

/**
 * 获取锁。已存在且仍有效则失败；pid 已消失或超时则接管并标记 stale。
 * @param {string} dir 档案目录
 * @param {{ nowMs: number, pid?: number }} input
 */
export async function acquireLock(dir, { nowMs, pid = process.pid }) {
  const file = join(dir, '.lock')
  await mkdir(dir, { recursive: true })

  try {
    await writeFile(file, JSON.stringify({ pid, startedAt: nowMs, heartbeatAt: nowMs, host: 'local' }), { encoding: 'utf8', flag: 'wx' })
    return { acquired: true, stale: false }
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
  }

  let holder = null
  try {
    holder = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    holder = null
  }

  const lastBeat = holder && Number.isFinite(holder.heartbeatAt) ? holder.heartbeatAt : holder?.startedAt
  const ageMs = Number.isFinite(lastBeat) ? nowMs - lastBeat : Infinity
  const dead = holder === null || !pidAlive(Number(holder.pid))
  const expired = ageMs > LOCK_STALE_MS

  if (!dead && !expired) return { acquired: false, stale: false }

  await writeFile(file, JSON.stringify({ pid, startedAt: nowMs, heartbeatAt: nowMs, host: 'local' }), 'utf8')
  return { acquired: true, stale: true }
}

/** @param {string} dir */
export async function releaseLock(dir) {
  try {
    await unlink(join(dir, '.lock'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
}

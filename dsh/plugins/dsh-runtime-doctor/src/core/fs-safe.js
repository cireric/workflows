/**
 * Filesystem primitives shared by all doctor tools.
 * Read-only: no writes; every read is contained, symlink-rejecting and capped.
 * @module dsh-runtime-doctor/core/fs-safe
 */
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export class PathEscapeError extends Error {
  constructor(message) { super(message); this.name = 'PathEscapeError' }
}
export class AbortedError extends Error {
  constructor(message = 'operation cancelled') { super(message); this.name = 'AbortedError' }
}

export function resolveDshHome(env = process.env) {
  return env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw new AbortedError()
}

export function isWithinPath(parent, child, win = process.platform === 'win32') {
  const normalize = value => {
    let out = path.resolve(value).replaceAll(String.fromCharCode(92), '/').replace(new RegExp(String.fromCharCode(92) + '+', 'g'), '/')
    if (out.length > 1 && out.endsWith('/')) out = out.slice(0, -1)
    return win ? out.toLowerCase() : out
  }
  const a = normalize(parent)
  const b = normalize(child)
  return b === a || b.startsWith(a + '/')
}

export async function lstatSafe(file) {
  try { return await lstat(file) } catch { return null }
}
export async function realpathSafe(file) {
  try { return await realpath(file) } catch { return null }
}

export async function resolveContained(base, candidate, options = {}) {
  throwIfAborted(options.signal)
  const baseReal = await realpath(base)
  const lexical = path.resolve(base, candidate)
  if (!isWithinPath(baseReal, lexical)) throw new PathEscapeError(`path escapes allowed root: ${candidate}`)
  const info = await lstat(lexical)
  if (info.isSymbolicLink()) throw new PathEscapeError(`symbolic link rejected: ${candidate}`)
  if (!info.isFile() && !info.isDirectory()) throw new PathEscapeError(`unsupported file type: ${candidate}`)
  const real = await realpath(lexical)
  if (!isWithinPath(baseReal, real)) throw new PathEscapeError(`path escapes allowed root: ${candidate}`)
  return { path: real, stat: info }
}

export function assertWithinPath(base, candidate) {
  if (!isWithinPath(base, candidate)) throw new PathEscapeError(`path escapes allowed root: ${candidate}`)
}

export async function readFileCapped(file, maxBytes, options = {}) {
  throwIfAborted(options.signal)
  const info = await lstatSafe(file)
  if (info === null) return { kind: 'missing' }
  if (info.isSymbolicLink()) return { kind: 'error', message: 'symbolic link rejected' }
  if (!info.isFile()) return { kind: 'error', message: 'not a regular file' }
  if (info.size > maxBytes) return { kind: 'too-large', size: info.size }
  const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0
  let handle
  try {
    handle = await open(file, constants.O_RDONLY | noFollow)
  } catch (error) {
    const code = error?.code
    if (code === 'ELOOP') return { kind: 'error', message: 'symbolic link rejected' }
    if (code === 'EINVAL' || code === 'ENOTSUP' || code === 'EPERM') handle = await open(file, 'r')
    else return { kind: 'error', message: String(error?.message ?? error).slice(0, 200) }
  }
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) return { kind: 'error', message: 'not a regular file' }
    if (stat.size > maxBytes) return { kind: 'too-large', size: stat.size }
    return { kind: 'ok', buffer: await handle.readFile() }
  } catch (error) {
    return { kind: 'error', message: String(error?.message ?? error).slice(0, 200) }
  } finally {
    await handle.close().catch(() => {})
  }
}

export async function readTextCapped(file, maxBytes, options = {}) {
  const result = await readFileCapped(file, maxBytes, options)
  if (result.kind !== 'ok') return result
  return { kind: 'ok', text: result.buffer.toString('utf8'), bytes: result.buffer.byteLength }
}

export async function listDir(dir, options = {}) {
  throwIfAborted(options.signal)
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.sort((a, b) => a.name.localeCompare(b.name))
  } catch { return [] }
}

export async function walkFiles(root, options = {}) {
  const { maxDepth = 3, maxFiles = 2000, signal, accept = () => true } = options
  const files = []
  let truncated = false
  const walk = async (dir, depth) => {
    throwIfAborted(signal)
    if (files.length >= maxFiles) { truncated = true; return }
    const entries = await listDir(dir, { signal })
    for (const entry of entries) {
      if (files.length >= maxFiles) { truncated = true; return }
      const full = path.join(dir, entry.name)
      const info = await lstatSafe(full)
      if (info === null || info.isSymbolicLink()) continue
      if (info.isDirectory()) {
        if (depth < maxDepth) await walk(full, depth + 1)
        continue
      }
      if (info.isFile() && accept(full, info)) files.push({ path: full, stat: info })
    }
  }
  await walk(root, 0)
  return { files, truncated }
}

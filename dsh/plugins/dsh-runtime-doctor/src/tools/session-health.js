/**
 * session_health: read-only session integrity diagnostics.
 * @module dsh-runtime-doctor/tools/session-health
 */
import path from 'node:path'
import { readdir } from 'node:fs/promises'
import { isWithinPath, lstatSafe, readFileCapped, realpathSafe, resolveDshHome, throwIfAborted, walkFiles } from '../core/fs-safe.js'
import { scanZstdFrames, decompressFrame, countEventTypes } from '../core/zstd.js'
import { suggestionFor } from '../core/report.js'

const EMPTY_SESSION_AGE_MS = 60_000
const OVERSIZED_SINGLE_FRAME_BYTES = 1_000_000
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024
const MAX_EVENTS = 200_000
const MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024
const SESSION_FILE_RE = /^session(?:\.v([1-9][0-9]*))?\.jsonl(?:\.zstd)?$/
const SESSION_ID_RE = /^[A-Za-z0-9._~-]+$/

const ERROR_CODES = new Set(['missing', 'not-zstd', 'invalid-magic', 'empty', 'torn', 'reserved-header', 'reserved-block', 'bad-header', 'deep-corrupt', 'deep-read-error', 'too-large'])
const SUSPICIOUS_CODES = new Set(['empty-session', 'oversized-single-frame', 'interrupted', 'stray-file', 'deep-skipped-large', 'migration-required'])

function fileKind(name) {
  if (name.endsWith('.tmp') || name.endsWith('.tmp.zstd')) return 'stray'
  const match = SESSION_FILE_RE.exec(name)
  if (match === null) return null
  return name.endsWith('.zstd') ? 'zstd' : 'jsonl'
}

export async function enumerateSessions(root, options = {}) {
  const { files, truncated } = await walkFiles(root, {
    maxDepth: 2,
    maxFiles: options.maxFiles ?? 2000,
    signal: options.signal,
    accept: file => fileKind(path.basename(file)) !== null,
  })
  const sessions = []
  for (const file of files) {
    const name = path.basename(file.path)
    const kind = fileKind(name)
    if (kind === null) continue
    const id = name.startsWith('session') ? path.basename(path.dirname(file.path)) : name
    sessions.push({ id, name, path: file.path, kind, bytes: file.stat.size, updatedAt: file.stat.mtimeMs, frames: null })
  }
  return { files: sessions, truncated }
}

async function formatStatusMap(ctx, signal) {
  const map = new Map()
  const persistence = ctx?.get?.('sessionPersistence')
  if (persistence?.list === undefined) return map
  try {
    for (const snapshot of await persistence.list({ signal })) {
      if (snapshot?.header?.id !== undefined && snapshot.formatStatus !== undefined) map.set(snapshot.header.id, snapshot.formatStatus)
    }
  } catch { /* optional service */ }
  return map
}

async function deepAnalyze(buffer, frames, signal) {
  throwIfAborted(signal)
  const counts = {}
  let total = 0
  let turnStarts = 0
  let turnEnds = 0
  let headerValid = false
  let decompressed = 0
  let truncated = false
  let first = true
  for (const frame of frames) {
    throwIfAborted(signal)
    if (total >= MAX_EVENTS || decompressed >= MAX_DECOMPRESSED_BYTES) { truncated = true; break }
    let plain
    try { plain = decompressFrame(buffer, frame) } catch (error) { return { status: 'decode-error', message: String(error?.message ?? error).slice(0, 160) } }
    decompressed += plain.byteLength
    const text = plain.toString('utf8')
    if (first) { headerValid = text.trimStart().startsWith('{"type":"session"'); first = false }
    const stats = countEventTypes(text)
    total += stats.total
    turnStarts += stats.turnStarts
    turnEnds += stats.turnEnds
    for (const [type, count] of Object.entries(stats.counts)) counts[type] = (counts[type] ?? 0) + count
  }
  const top = Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 20))
  return { status: 'ok', headerValid, events: { totalEvents: total, turnStarts, turnEnds, typeCounts: top, truncated }, interruptedTurns: Math.max(0, turnStarts - turnEnds) }
}

async function diagnoseFile(file, options = {}) {
  const diagnosis = { id: file.id, path: file.path, bytes: file.bytes, frames: null, estimatedEventBatches: null, issues: [] }
  if (file.kind === 'stray') { diagnosis.issues.push('stray-file'); return diagnosis }
  if (file.bytes === 0) { diagnosis.issues.push('empty'); return diagnosis }
  if (file.kind === 'jsonl') { diagnosis.issues.push('not-zstd'); return diagnosis }
  const read = await readFileCapped(file.path, options.maxBytes ?? DEFAULT_MAX_BYTES, { signal: options.signal })
  if (read.kind === 'too-large') { diagnosis.issues.push('too-large'); return diagnosis }
  if (read.kind !== 'ok') { diagnosis.issues.push('deep-read-error'); return diagnosis }
  const scan = scanZstdFrames(read.buffer)
  diagnosis.frames = scan.frames.length
  diagnosis.estimatedEventBatches = scan.frames.length > 0 ? Math.max(0, scan.frames.length - 1) : null
  if (scan.error === 'not-zstd') { diagnosis.issues.push('not-zstd'); return diagnosis }
  if (scan.error === 'invalid-magic') { diagnosis.issues.push('invalid-magic'); return diagnosis }
  if (scan.error === 'reserved-header') { diagnosis.issues.push('reserved-header'); return diagnosis }
  if (scan.error === 'reserved-block') { diagnosis.issues.push('reserved-block'); return diagnosis }
  if (scan.error === 'truncated') { diagnosis.issues.push('torn'); return diagnosis }
  if (scan.frames.length === 1) {
    if (file.bytes > OVERSIZED_SINGLE_FRAME_BYTES) diagnosis.issues.push('oversized-single-frame')
    if (Date.now() - file.updatedAt > EMPTY_SESSION_AGE_MS) diagnosis.issues.push('empty-session')
  }
  const status = options.formatStatus?.get(file.id)
  if (status === 'migration-required') diagnosis.issues.push('migration-required')
  if (options.deep === true) {
    const deep = await deepAnalyze(read.buffer, scan.frames, options.signal)
    if (deep.status === 'ok') {
      if (!deep.headerValid) diagnosis.issues.push('bad-header')
      if (deep.interruptedTurns > 0) diagnosis.issues.push('interrupted')
      diagnosis.deep = deep
    } else {
      diagnosis.issues.push(deep.status === 'too-large' ? 'deep-skipped-large' : 'deep-corrupt')
      diagnosis.deep = deep
    }
  }
  return diagnosis
}

function countIssues(diagnoses) {
  const errors = {}
  const suspicious = {}
  for (const diagnosis of diagnoses) {
    for (const code of diagnosis.issues) {
      const bucket = ERROR_CODES.has(code) ? errors : suspicious
      bucket[code] = (bucket[code] ?? 0) + 1
    }
  }
  return { errors, suspicious }
}

function buildHealthReport(root, diagnoses, deep) {
  const { errors, suspicious } = countIssues(diagnoses)
  const totals = {
    bytes: diagnoses.reduce((sum, item) => sum + item.bytes, 0),
    frames: diagnoses.reduce((sum, item) => sum + (item.frames ?? 0), 0),
    estimatedEventBatches: diagnoses.reduce((sum, item) => sum + (item.estimatedEventBatches ?? 0), 0),
  }
  const suggestions = []
  for (const code of [...ERROR_CODES, ...SUSPICIOUS_CODES]) {
    const count = (errors[code] ?? 0) + (suspicious[code] ?? 0)
    if (count > 0) suggestions.push(`${count} 个 ${code}：${suggestionFor(code)}`)
  }
  if (deep === 'unavailable') suggestions.push('深度分析不可用：已降级为帧级扫描')
  return { root, scanned: diagnoses.length, errors, suspicious, totals, detail: diagnoses, deep, suggestions }
}

async function resolveSessionTarget(root, pathOrId) {
  if (typeof pathOrId !== 'string' || pathOrId === '') throw new Error('session_health: path must not be empty')
  const isAbsolute = /^[a-zA-Z]:[\\/]/.test(pathOrId) || pathOrId.startsWith('/')
  if (isAbsolute) {
    const info = await lstatSafe(pathOrId)
    if (info === null) throw new Error(`session_health: path not found: ${pathOrId}`)
    if (info.isSymbolicLink()) throw new Error('session_health: symbolic links are not allowed')
    const real = await realpathSafe(pathOrId)
    if (real === null || !isWithinPath(root, real)) throw new Error('session_health: path is outside the sessions root')
    if (info.isDirectory()) {
      const entries = await readdir(real).catch(() => [])
      const candidates = entries.filter(name => SESSION_FILE_RE.test(name)).sort()
      if (candidates.length === 0) throw new Error('session_health: no session file inside directory')
      return path.join(real, candidates[candidates.length - 1])
    }
    return real
  }
  if (!SESSION_ID_RE.test(pathOrId) || /^\.+$/.test(pathOrId) || pathOrId.includes('/') || pathOrId.includes('\\')) throw new Error(`session_health: invalid session id "${pathOrId}"`)
  const projects = await readdir(root, { withFileTypes: true }).catch(() => [])
  const candidates = []
  for (const entry of projects) {
    if (!entry.isDirectory()) continue
    const dir = path.join(root, entry.name, pathOrId)
    const files = await readdir(dir).catch(() => [])
    for (const name of files.filter(name => SESSION_FILE_RE.test(name)).sort()) candidates.push(path.join(dir, name))
  }
  const direct = path.join(root, pathOrId)
  const directFiles = await readdir(direct).catch(() => [])
  for (const name of directFiles.filter(name => SESSION_FILE_RE.test(name)).sort()) candidates.push(path.join(direct, name))
  if (candidates.length === 0) throw new Error(`session_health: session not found: ${pathOrId}`)
  const real = await realpathSafe(candidates[0])
  if (real === null || !isWithinPath(root, real)) throw new Error('session_health: session resolves outside the sessions root')
  return real
}

function diagnosisForDisplay(diagnosis, withDeep) {
  return {
    id: diagnosis.id, path: diagnosis.path, bytes: diagnosis.bytes, frames: diagnosis.frames,
    estimatedEventBatches: diagnosis.estimatedEventBatches, issues: diagnosis.issues,
    ...(withDeep && diagnosis.deep !== undefined ? { deep: diagnosis.deep } : {}),
  }
}

export async function runSessionHealth(args, options = {}) {
  const action = String(args.action ?? '')
  if (!['scan', 'file', 'stats'].includes(action)) throw new Error(`session_health: unknown action "${action}"`)
  const root = options.root ?? path.join(resolveDshHome(), 'sessions')
  const deepRequested = action === 'stats' ? false : (typeof args.deep === 'boolean' ? args.deep : options.sessionDeep === true)
  const detailRequested = action === 'stats' ? false : args.detail !== false
  const formatStatus = await formatStatusMap(options.ctx, options.signal)
  if (action === 'scan' || action === 'stats') {
    const { files } = await enumerateSessions(root, { signal: options.signal, maxFiles: options.maxFiles })
    const diagnoses = []
    for (const file of files) diagnoses.push(await diagnoseFile(file, { signal: options.signal, maxBytes: options.maxBytes, deep: deepRequested, formatStatus }))
    const deepFailures = diagnoses.filter(item => item.deep !== undefined && item.deep.status !== 'ok').length
    const deep = deepRequested ? (diagnoses.length === 0 ? false : deepFailures === diagnoses.length ? 'unavailable' : true) : false
    const report = buildHealthReport(root, diagnoses, deep)
    report.detail = detailRequested ? diagnoses.filter(item => item.issues.length > 0).map(item => diagnosisForDisplay(item, deepRequested)) : []
    return report
  }
  const target = await resolveSessionTarget(root, args.path)
  const info = await lstatSafe(target)
  if (info === null) throw new Error('session_health: file not found')
  const file = { id: path.basename(path.dirname(target)), path: target, kind: target.endsWith('.jsonl.zstd') ? 'zstd' : 'jsonl', bytes: info.size, updatedAt: info.mtimeMs, frames: null }
  const diagnosis = await diagnoseFile(file, { signal: options.signal, maxBytes: options.maxBytes, deep: deepRequested, formatStatus })
  const report = buildHealthReport(root, [diagnosis], deepRequested ? (diagnosis.deep?.status === 'ok' ? true : 'unavailable') : false)
  report.detail = detailRequested ? [diagnosisForDisplay(diagnosis, deepRequested)] : []
  return report
}

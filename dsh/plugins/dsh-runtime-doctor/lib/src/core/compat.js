/**
 * Dependency-free semver range checks for DSH plugin manifests.
 * @module dsh-runtime-doctor/core/compat
 */
import { readFile } from 'node:fs/promises'

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

function parseVersion(value) {
  const match = VERSION_RE.exec(String(value).trim())
  if (match === null) return null
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre: match[4] === undefined ? [] : match[4].split('.') }
}

function comparePre(a, b) {
  if (a.length === 0 && b.length === 0) return 0
  if (a.length === 0) return 1
  if (b.length === 0) return -1
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i]
    const y = b[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x)
    const ny = /^\d+$/.test(y)
    if (nx && ny) {
      const d = Number(x) - Number(y)
      if (d !== 0) return d < 0 ? -1 : 1
    } else if (nx) return -1
    else if (ny) return 1
    else {
      const d = x.localeCompare(y)
      if (d !== 0) return d < 0 ? -1 : 1
    }
  }
  return 0
}

export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (a === null || b === null) return 0
  if (a.major !== b.major) return a.major < b.major ? -1 : 1
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1
  return comparePre(a.pre, b.pre)
}

function tokenSatisfied(version, token) {
  const raw = token.trim()
  if (raw === '' || raw === '*' || raw === 'x' || raw === 'X' || raw === 'workspace:*') return true
  if (raw.startsWith('workspace:')) return true
  if (raw === 'latest' || raw === 'next') return true
  const match = /^(>=|<=|>|<|=|\^|~)?\s*(.+)$/.exec(raw)
  if (match === null) return false
  const op = match[1] ?? '='
  const value = match[2].trim()
  if (/^\d+(?:\.\d+)?\.(?:x|X|\*)$/.test(value) || /^\d+\.(?:x|X|\*)$/.test(value) || /^(?:x|X|\*)$/.test(value)) {
    const parts = value.split('.')
    const current = parseVersion(version)
    if (current === null) return false
    const majorOk = parts[0] === 'x' || parts[0] === 'X' || parts[0] === '*' || Number(parts[0]) === current.major
    const minorOk = parts[1] === undefined || parts[1] === 'x' || parts[1] === 'X' || parts[1] === '*' || Number(parts[1]) === current.minor
    const patchOk = parts[2] === undefined || parts[2] === 'x' || parts[2] === 'X' || parts[2] === '*' || Number(parts[2]) === current.patch
    return majorOk && minorOk && patchOk
  }
  const target = parseVersion(value)
  if (target === null) return false
  const cmp = compareVersions(version, value)
  if (op === '>=') return cmp >= 0
  if (op === '>') return cmp > 0
  if (op === '<=') return cmp <= 0
  if (op === '<') return cmp < 0
  if (op === '=') return cmp === 0
  if (op === '^') {
    if (cmp < 0) return false
    const current = parseVersion(version)
    if (current === null) return false
    if (target.major > 0) return current.major === target.major
    if (target.minor > 0) return current.major === 0 && current.minor === target.minor
    return current.major === 0 && current.minor === 0 && current.patch === target.patch
  }
  if (op === '~') {
    if (cmp < 0) return false
    const current = parseVersion(version)
    if (current === null) return false
    return current.major === target.major && current.minor === target.minor
  }
  return false
}

export function satisfies(version, range) {
  if (typeof range !== 'string' || range.trim() === '') return false
  if (parseVersion(version) === null) return false
  return range.split('||').some(part => {
    const tokens = part.trim().split(/\s+/).filter(Boolean)
    return tokens.length > 0 && tokens.every(token => tokenSatisfied(version, token))
  })
}

export function evaluateCompatibility(manifest, runtimeVersion) {
  const fields = manifest !== null && typeof manifest === 'object' ? manifest : {}
  const engines = fields.engines !== null && typeof fields.engines === 'object' ? fields.engines : {}
  if (Object.hasOwn(engines, 'dsh')) {
    const range = engines.dsh
    if (typeof range !== 'string' || !satisfies(runtimeVersion, range)) {
      return { name: fields.name, version: fields.version, runtimeVersion, requirements: { 'engines.dsh': String(range) } }
    }
    return undefined
  }
  const peers = fields.peerDependencies !== null && typeof fields.peerDependencies === 'object' ? fields.peerDependencies : {}
  const requirements = {}
  for (const [name, range] of Object.entries(peers)) {
    if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue
    if (typeof range !== 'string') { requirements[name] = String(range); continue }
    if (range.startsWith('workspace:')) continue
    if (!satisfies(runtimeVersion, range)) requirements[name] = range
  }
  if (Object.keys(requirements).length === 0) return undefined
  return { name: fields.name, version: fields.version, runtimeVersion, requirements }
}

export async function readJsonSafe(file) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return null }
}

export async function readCompatibilityExemptions(profileDir) {
  const data = await readJsonSafe(`${profileDir}/compatibility.json`)
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return { exemptions: {}, warnings: [] }
  const exemptions = {}
  const warnings = []
  for (const [key, value] of Object.entries(data)) {
    if (!Array.isArray(value) || value.some(v => typeof v !== 'string')) {
      warnings.push(`${key}: expected an array of exact DSH versions`)
      continue
    }
    exemptions[key] = value
  }
  return { exemptions, warnings }
}

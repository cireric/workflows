/**
 * Secret detection and redaction shared by the security/session tools.
 * Full secret values are used only for a process-local HMAC fingerprint and
 * never returned in a report.
 * @module dsh-runtime-doctor/core/redact
 */
import { createHmac, randomBytes } from 'node:crypto'
import path from 'node:path'

const SECRET_PATTERNS = [
  { kind: 'private-key', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { kind: 'api-key', re: /\b(?:sk|pk)-[A-Za-z0-9_-]{12,}\b/ },
  { kind: 'api-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: 'api-key', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { kind: 'api-key', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { kind: 'api-key', re: /\bdsh_[A-Za-z0-9]{16,}\b/ },
  {
    kind: 'generic-secret',
    re: /\b(?:api[_-]?key|access[_-]?key|secret|token|password|passwd|private[_-]?key|client[_-]?secret)\b["']?\s*[:=]\s*["']?([A-Za-z0-9+/_.=-]{12,})/i,
    group: 1,
  },
]
const TEST_ALLOWLIST = [/^dsh_test_not_a_real_secret_/]

function lineOf(text, index) {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1
  return line
}

export function scanSecrets(text, allowlist = TEST_ALLOWLIST) {
  const hits = []
  const seen = new Set()
  for (const pattern of SECRET_PATTERNS) {
    const regex = new RegExp(pattern.re.source, pattern.re.flags.includes('g') ? pattern.re.flags : `${pattern.re.flags}g`)
    for (const match of text.matchAll(regex)) {
      const value = pattern.group === 1 ? (match[1] ?? match[0]) : match[0]
      if (allowlist.some(re => re.test(value))) continue
      if (seen.has(value)) continue
      seen.add(value)
      hits.push({ kind: pattern.kind, value, index: match.index ?? 0, line: lineOf(text, match.index ?? 0) })
    }
  }
  return hits.sort((a, b) => a.index - b.index)
}

export function redactText(text, allowlist = TEST_ALLOWLIST) {
  let out = String(text)
  for (const pattern of SECRET_PATTERNS) {
    const regex = new RegExp(pattern.re.source, pattern.re.flags.includes('g') ? pattern.re.flags : `${pattern.re.flags}g`)
    out = out.replace(regex, match => (allowlist.some(re => re.test(match)) ? match : '<redacted>'))
  }
  return out
}

export class Redactor {
  constructor() { this.key = randomBytes(32) }
  fingerprint(value) {
    return createHmac('sha256', this.key).update(String(value)).digest('hex').slice(0, 16)
  }
  evidence(hit, redactedPath) {
    return {
      path: redactedPath,
      line: hit.line,
      secretKind: hit.kind,
      secretLength: hit.value.length,
      fingerprint: this.fingerprint(hit.value),
      redacted: true,
    }
  }
}

export function redactPath(file, root, home) {
  const normalized = path.resolve(file).split(path.sep).join('/')
  const roots = [
    { base: path.resolve(root).split(path.sep).join('/'), label: '$DSH_HOME' },
    { base: path.resolve(home).split(path.sep).join('/'), label: '~' },
  ]
  for (const { base, label } of roots) {
    const b = base.endsWith('/') ? base.slice(0, -1) : base
    if (normalized === b) return label
    if (normalized.startsWith(`${b}/`)) return `${label}/${normalized.slice(b.length + 1)}`
  }
  return `…/${path.basename(normalized)}`
}

export function displayUrl(raw) {
  try {
    const url = new URL(raw)
    const safePath = url.pathname && url.pathname !== '/' ? `${url.pathname.slice(0, 24)}${url.pathname.length > 24 ? '…' : ''}` : ''
    return `${url.protocol}//${url.host}${safePath}`
  } catch {
    const text = String(raw)
    return text.length <= 32 ? text : `${text.slice(0, 16)}…${text.slice(-8)}`
  }
}

export function safeErrorMessage(error, root, home) {
  let message = String(error?.message ?? error)
  message = message.replaceAll(path.resolve(root), '$DSH_HOME')
  message = message.replaceAll(path.resolve(home), '~')
  message = redactText(message)
  return message.length > 200 ? `${message.slice(0, 200)}…` : message
}

export function isLoopbackHost(host) {
  const h = String(host).trim().toLowerCase().replace(/^\[|\]$/g, '')
  return h === '' || h === 'localhost' || h === 'localhost.localdomain' || h === '::1' || /^127\./.test(h)
}

export function isWildcardHost(host) {
  const h = String(host).trim().toLowerCase()
  return h === '0.0.0.0' || h === '::' || h === '[::]' || h === '*'
}

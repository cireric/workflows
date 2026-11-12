/**
 * security_audit: read-only local DSH security posture audit.
 * @module dsh-runtime-doctor/tools/security-audit
 */
import path from 'node:path'
import os from 'node:os'
import { readdir } from 'node:fs/promises'
import {
  AbortedError,
  isWithinPath,
  lstatSafe,
  readFileCapped,
  readTextCapped,
  realpathSafe,
  resolveDshHome,
  throwIfAborted,
  walkFiles,
} from '../core/fs-safe.js'
import {
  Redactor,
  displayUrl,
  isLoopbackHost,
  isWildcardHost,
  redactPath,
  safeErrorMessage,
  scanSecrets,
} from '../core/redact.js'
import { applyDetail, buildReport, check, finding, suggestionFor } from '../core/report.js'
import { readCompatibilityExemptions } from '../core/compat.js'
import { scanZstdFrames } from '../core/zstd.js'
import { parsePatchText } from './plugin-check.js'

const MAX_CONFIG_BYTES = 1024 * 1024
const MAX_FILES = 2000

export const SECURITY_RULES = [
  { code: 'secret-in-settings', category: 'config', severity: 'high', critical: true, description: '非凭据配置出现疑似秘密' },
  { code: 'inline-private-key', category: 'config', severity: 'critical', critical: true, description: '配置内出现 PEM 私钥头' },
  { code: 'legacy-settings-imported', category: 'config', severity: 'medium', critical: false, description: '迁移后的 settings.yaml.imported 仍存在' },
  { code: 'secret-in-log', category: 'config', severity: 'high', critical: false, description: '日志/spill 文件出现疑似秘密' },
  { code: 'skill-invalid-frontmatter', category: 'skills', severity: 'low', critical: false, description: 'SKILL.md 缺少 name/description frontmatter' },
  { code: 'skill-duplicate-name', category: 'skills', severity: 'medium', critical: false, description: '多个技能目录声明同一 name' },
  { code: 'skill-script-capability', category: 'skills', severity: 'medium', critical: false, description: '技能脚本包含进程/网络/动态执行能力' },
  { code: 'mcp-stdio-command', category: 'mcp', severity: 'low', critical: false, description: 'MCP stdio server 启动命令' },
  { code: 'mcp-plaintext-external', category: 'mcp', severity: 'high', critical: false, description: 'MCP remote endpoint 使用明文 HTTP' },
  { code: 'mcp-auth-header', category: 'mcp', severity: 'low', critical: false, description: 'MCP remote endpoint 配置了请求头' },
  { code: 'credential-file-permissions', category: 'config', severity: 'high', critical: true, description: '凭据文件权限过宽' },
  { code: 'env-expansion-missing', category: 'config', severity: 'medium', critical: false, description: '配置引用的环境变量缺失' },
  { code: 'profile-path-outside-root', category: 'config', severity: 'high', critical: true, description: 'link/file/path/root 指向 DSH_HOME 之外' },
  { code: 'profile-version-exemption', category: 'config', severity: 'medium', critical: false, description: '存在精确版本兼容性豁免' },
  { code: 'install-build-approved', category: 'config', severity: 'medium', critical: false, description: 'allowBuilds 已批准安装脚本' },
  { code: 'install-build-pending', category: 'config', severity: 'low', critical: false, description: 'allowBuilds 仍有待决定项' },
  { code: 'plugin-unresolved', category: 'plugins', severity: 'high', critical: true, description: '声明的插件无法解析' },
  { code: 'plugin-unpinned-git', category: 'plugins', severity: 'medium', critical: false, description: 'Git 来源未固定 commit/tag' },
  { code: 'plugin-workspace-runtime', category: 'plugins', severity: 'medium', critical: false, description: '运行依赖 link/file/workspace' },
  { code: 'plugin-package-mismatch', category: 'plugins', severity: 'high', critical: true, description: '依赖名与包名不一致' },
  { code: 'plugin-official-scope-misuse', category: 'plugins', severity: 'high', critical: true, description: '第三方包占用 @deepseek-ai scope' },
  { code: 'duplicate-row-id', category: 'plugins', severity: 'medium', critical: true, description: 'profile 内重复 row id' },
  { code: 'install-script', category: 'plugins', severity: 'medium', critical: false, description: '插件声明安装期执行脚本' },
  { code: 'secret-like-file', category: 'plugins', severity: 'high', critical: false, description: '插件包携带疑似秘密文件' },
  { code: 'dynamic-code-execution', category: 'plugins', severity: 'high', critical: false, description: '源码含 eval/new Function/vm 能力' },
  { code: 'process-execution-capability', category: 'plugins', severity: 'medium', critical: false, description: '源码含子进程/worker 能力' },
  { code: 'network-capability', category: 'plugins', severity: 'medium', critical: false, description: '源码含网络/fetch 能力' },
  { code: 'session-root-permissions', category: 'sessions', severity: 'high', critical: true, description: 'sessions 目录权限过宽' },
  { code: 'session-file-permissions', category: 'sessions', severity: 'medium', critical: false, description: '会话文件权限过宽' },
  { code: 'session-symlink', category: 'sessions', severity: 'high', critical: true, description: 'sessions 下存在 symlink/junction' },
  { code: 'session-non-zstd', category: 'sessions', severity: 'low', critical: false, description: '预期 zstd 文件不是 zstd' },
  { code: 'session-torn-frame', category: 'sessions', severity: 'medium', critical: false, description: 'zstd frame 截断' },
  { code: 'session-temp-residue', category: 'sessions', severity: 'low', critical: false, description: '临时/残留文件' },
  { code: 'plaintext-external-endpoint', category: 'network', severity: 'high', critical: true, description: '凭据相关 endpoint 使用明文 HTTP' },
  { code: 'external-credential-target', category: 'network', severity: 'high', critical: true, description: '凭据可能发往外部目标' },
  { code: 'plaintext-http-external', category: 'network', severity: 'high', critical: true, description: '外部目标使用明文 HTTP' },
  { code: 'listen-all-interfaces', category: 'network', severity: 'high', critical: true, description: '服务监听所有接口' },
  { code: 'missing-auth-on-exposed-service', category: 'network', severity: 'high', critical: true, description: '非 loopback 暴露且无认证证据' },
  { code: 'weak-cors', category: 'network', severity: 'medium', critical: false, description: 'CORS 允许任意 origin' },
  { code: 'external-model-discovery', category: 'network', severity: 'high', critical: true, description: 'model discovery 指向非 allowlist 目标' },
  { code: 'webserver-non-loopback', category: 'network', severity: 'high', critical: true, description: 'webserver 绑定非 loopback 地址' },
  { code: 'webserver-plaintext-external', category: 'network', severity: 'high', critical: true, description: '非 loopback webserver 未启用 TLS' },
  { code: 'unknown-listener-state', category: 'network', severity: 'info', critical: false, description: '无法确定实际监听状态' },
]

const RULE_BY_CODE = new Map(SECURITY_RULES.map(rule => [rule.code, rule]))
const CONFIG_NAMES = new Set([
  'settings.yaml', 'settings.yml', 'settings.json', 'settings.yaml.imported',
  '.credentials.yaml', 'credentials.yaml', 'credentials.yml', 'credentials.json',
  'config.yaml', 'config.yml', 'config.json', '.env', 'env',
  'cordis.patch.yml', 'cordis.yml', 'compatibility.json', 'pnpm-workspace.yaml', 'package.json',
])
const URL_RE = /https?:\/\/[^\s"'<>)\]]+/g
const ENV_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g

function stripQuotes(value) {
  const match = /^(['"])(.*)\1$/.exec(String(value).trim())
  return match === null ? String(value).trim() : match[2]
}

function configKind(name) {  if (name === '.credentials.yaml' || /^credentials\./i.test(name)) return 'credentials'
  if (name === 'cordis.patch.yml' || name === 'cordis.yml') return 'patch'
  if (name === 'package.json') return 'package'
  if (name === 'compatibility.json') return 'compatibility'
  if (name === 'pnpm-workspace.yaml') return 'workspace'
  if (name === '.env' || name === 'env') return 'env'
  if (name.startsWith('settings.')) return 'settings'
  return 'config'
}

function addFinding(findings, input) {
  findings.push(finding({
    code: input.code,
    severity: input.severity ?? RULE_BY_CODE.get(input.code)?.severity ?? 'info',
    category: input.category ?? RULE_BY_CODE.get(input.code)?.category ?? 'config',
    subject: input.subject,
    exposure: input.exposure,
    recommendation: input.recommendation ?? suggestionFor(input.code, input.detail),
    confidence: input.confidence ?? 'medium',
    evidence: input.evidence,
  }))
}

function addCheck(checks, code, state, subject, options = {}) {
  const rule = RULE_BY_CODE.get(code)
  checks.push(check({
    code, state, subject,
    severity: options.severity ?? rule?.severity ?? 'info',
    critical: options.critical ?? rule?.critical === true,
    reason: options.reason,
    skipReason: options.skipReason,
  }))
}

async function discoverConfigFiles(root, options = {}) {
  const { profile, signal } = options
  const files = []
  const warnings = []
  const addDir = async (dir, depth) => {
    if (files.length >= MAX_FILES) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(error => {
      warnings.push(`cannot read ${dir}: ${error.message}`)
      return []
    })
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (files.length >= MAX_FILES) return
      const full = path.join(dir, entry.name)
      const info = await lstatSafe(full)
      if (info === null || info.isSymbolicLink()) continue
      if (info.isDirectory()) {
        if (depth === 0 && entry.name === 'profiles') await addDir(full, 1)
        else if (depth === 1 && (profile === undefined || entry.name === profile)) await addDir(full, 2)
        continue
      }
      if (info.isFile() && CONFIG_NAMES.has(entry.name)) {
        files.push({ path: full, rel: path.relative(root, full).replaceAll('\\', '/'), name: entry.name, kind: configKind(entry.name) })
      }
    }
  }
  await addDir(root, 0)
  return { files, warnings }
}

function posixModeIssues(stat, kind) {
  if (process.platform === 'win32') return { supported: false, reason: 'POSIX mode is unavailable on Windows' }
  const mode = stat.mode & 0o777
  const issues = []
  if ((mode & 0o004) !== 0) issues.push({ severity: 'high', detail: 'world-readable' })
  if ((mode & 0o002) !== 0) issues.push({ severity: 'high', detail: 'world-writable' })
  if ((mode & 0o040) !== 0) issues.push({ severity: 'medium', detail: 'group-readable' })
  if ((mode & 0o020) !== 0) issues.push({ severity: 'high', detail: 'group-writable' })
  void kind
  return { supported: true, mode, issues }
}

async function scanConfig(ctx) {
  throwIfAborted(ctx.signal)
  const findings = []
  const checks = []
  const discovery = await discoverConfigFiles(ctx.root, { profile: ctx.profile, signal: ctx.signal })
  let sawCredentials = false
  for (const file of discovery.files) {
    const read = await readTextCapped(file.path, MAX_CONFIG_BYTES, { signal: ctx.signal })
    if (read.kind === 'missing') continue
    if (read.kind === 'too-large') {
      addCheck(checks, 'unknown-config-format', 'skipped', file.rel, { skipReason: 'budget', reason: 'file exceeds 1 MiB' })
      continue
    }
    if (read.kind !== 'ok') {
      addCheck(checks, 'unknown-config-format', 'error', file.rel, { reason: 'read failed' })
      continue
    }
    const text = read.text
    const redactedPath = redactPath(file.path, ctx.root, ctx.home)
    const isCred = file.kind === 'credentials'
    if (isCred) {
      sawCredentials = true
      const info = await lstatSafe(file.path)
      if (info !== null) {
        const perm = posixModeIssues(info, 'credentials')
        if (!perm.supported) addCheck(checks, 'credential-file-permissions', 'skipped', file.rel, { skipReason: 'platform', reason: perm.reason })
        else if (perm.issues.length > 0) {
          const severity = perm.issues.some(item => item.severity === 'high') ? 'high' : 'medium'
          addFinding(findings, { code: 'credential-file-permissions', severity, subject: file.rel, exposure: perm.issues.map(item => item.detail).join('; '), evidence: { path: redactedPath, redacted: true } })
          addCheck(checks, 'credential-file-permissions', 'finding', file.rel, { severity })
        } else addCheck(checks, 'credential-file-permissions', 'pass', file.rel)
      }
    } else {
      const hits = scanSecrets(text)
      if (hits.length > 0) {
        for (const hit of hits) {
          addFinding(findings, {
            code: hit.kind === 'private-key' ? 'inline-private-key' : 'secret-in-settings',
            severity: hit.kind === 'private-key' ? 'critical' : 'high',
            subject: file.rel,
            exposure: `发现 ${hit.kind} 疑似秘密`,
            evidence: ctx.redactor.evidence(hit, redactedPath),
            confidence: hit.kind === 'api-key' ? 'high' : 'medium',
          })
        }
        addCheck(checks, 'secret-in-settings', 'finding', file.rel, { severity: 'high' })
      } else addCheck(checks, 'secret-in-settings', 'pass', file.rel)
      addCheck(checks, 'inline-private-key', hits.some(hit => hit.kind === 'private-key') ? 'finding' : 'pass', file.rel, { severity: 'critical' })
      if (file.name.endsWith('.imported')) {
        addFinding(findings, { code: 'legacy-settings-imported', subject: file.rel, exposure: 'settings.yaml 已迁移，但 .imported 文件仍保留旧配置（可能含秘密）', evidence: { path: redactedPath, redacted: true } })
      }
    }
    const missing = new Set()
    for (const match of text.matchAll(ENV_RE)) if (!(match[1] in process.env)) missing.add(match[1])
    if (missing.size > 0) {
      for (const name of [...missing].sort()) addFinding(findings, { code: 'env-expansion-missing', subject: `${file.rel}:${name}`, exposure: `配置引用的环境变量 ${name} 未设置`, evidence: { value: `\${${name}}`, redacted: false } })
      addCheck(checks, 'env-expansion-missing', 'finding', file.rel, { severity: 'medium' })
    } else addCheck(checks, 'env-expansion-missing', 'pass', file.rel)
    let pathFlagged = false
    for (const match of text.matchAll(/^\s*(?:link|file|path|root):\s*(\S+)/gm)) {
      const value = match[1].replace(/^['"]|['"]$/g, '')
      if (/^https?:/i.test(value)) continue
      const resolved = path.isAbsolute(value) ? value : path.resolve(path.dirname(file.path), value)
      if (!isWithinPath(ctx.root, resolved)) {
        pathFlagged = true
        addFinding(findings, { code: 'profile-path-outside-root', subject: `${file.rel}:path`, exposure: '配置路径指向 DSH_HOME 之外', evidence: { path: redactedPath, value, redacted: true } })
      }
    }
    addCheck(checks, 'profile-path-outside-root', pathFlagged ? 'finding' : 'pass', file.rel, { severity: 'high' })
    const urls = new Set()
    for (const match of text.matchAll(URL_RE)) urls.add(match[0])
    for (const raw of urls) {
      let url
      try { url = new URL(raw) } catch { continue }
      const loopback = isLoopbackHost(url.hostname)
      if (url.protocol === 'http:' && !loopback) addFinding(findings, { code: 'plaintext-external-endpoint', subject: file.rel, exposure: '外部 endpoint 使用明文 HTTP', evidence: { value: displayUrl(raw), redacted: true }, confidence: 'high' })
      if (url.username !== '' || url.password !== '') addFinding(findings, { code: 'external-credential-target', subject: file.rel, exposure: 'URL 内嵌 userinfo', evidence: { value: displayUrl(raw), redacted: true }, confidence: 'high' })
    }
    if (file.kind === 'compatibility') {
      const parsed = await readCompatibilityExemptions(path.dirname(file.path))
      for (const key of Object.keys(parsed.exemptions)) addFinding(findings, { code: 'profile-version-exemption', subject: key, exposure: '存在精确版本兼容性豁免，可能绕过 DSH 兼容门禁', evidence: { value: key, redacted: false } })
      for (const warning of parsed.warnings) addFinding(findings, { code: 'profile-version-exemption', severity: 'low', subject: file.rel, exposure: warning, evidence: { path: redactedPath, redacted: true } })
    }
    if (file.kind === 'workspace') {
      let inBuilds = false
      for (const line of text.split('\n')) {
        if (/^allowBuilds:\s*$/.test(line.trim())) { inBuilds = true; continue }
        if (inBuilds && /^\S/.test(line) && !line.trim().startsWith('-')) break
        if (!inBuilds) continue
        const match = /^\s{2,}([^:#]+):\s*(.+)$/.exec(line)
        if (match === null) continue
        const name = match[1].trim()
        const value = match[2].trim()
        if (value === 'true') addFinding(findings, { code: 'install-build-approved', subject: name, exposure: 'allowBuilds 允许该包在安装时执行构建脚本', evidence: { value: name, redacted: false } })
        else if (value === 'false') continue
        else if (/set this to true or false/.test(value)) addFinding(findings, { code: 'install-build-pending', subject: name, exposure: 'allowBuilds 仍有待决定项', evidence: { value: name, redacted: false } })
        else if (name.includes('*') || name.includes('?')) addFinding(findings, { code: 'install-build-approved', subject: name, exposure: 'allowBuilds 使用通配规则', evidence: { value: name, redacted: false } })
      }
    }
  }
  if (!sawCredentials) addCheck(checks, 'credential-file-permissions', 'skipped', '(no credentials file)', { skipReason: 'not-applicable' })
  return { findings, checks, truncated: discovery.files.length >= MAX_FILES }
}

function classifySource(spec) {
  if (typeof spec !== 'string') return { kind: 'unknown' }
  if (/^(?:git\+|git@|github:|gitlab:|bitbucket:)/.test(spec) || /\.git(?:#|$)/.test(spec)) return { kind: 'git', pinned: /[#@][0-9a-fA-F]{7,40}$/.test(spec) || /#v?\d+\.\d+/.test(spec) }
  if (spec.startsWith('link:')) return { kind: 'link' }
  if (spec.startsWith('file:')) return { kind: 'file' }
  if (spec.startsWith('workspace:')) return { kind: 'workspace' }
  return { kind: 'npm' }
}

async function readPackageJson(dir) {
  const read = await readTextCapped(path.join(dir, 'package.json'), MAX_CONFIG_BYTES)
  if (read.kind !== 'ok') return null
  try { return JSON.parse(read.text) } catch { return null }
}

async function scanPlugins(ctx) {
  throwIfAborted(ctx.signal)
  const findings = []
  const checks = []
  const profilesDir = path.join(ctx.root, 'profiles')
  const profiles = (await readdir(profilesDir, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isDirectory() && (ctx.profile === undefined || entry.name === ctx.profile))
    .map(entry => path.join(profilesDir, entry.name))
  if (profiles.length === 0) {
    addCheck(checks, 'plugin-unresolved', 'skipped', '(no profiles)', { skipReason: 'not-applicable' })
    return { findings, checks, truncated: false }
  }
  for (const profileDir of profiles) {
    const seenIds = new Map()
    const pkg = await readPackageJson(profileDir)
    const bundles = pkg?.dsh?.profile?.bundles
    if (Array.isArray(bundles)) {
      for (const name of bundles) {
        if (typeof name !== 'string') continue
        if (seenIds.has(name)) addFinding(findings, { code: 'duplicate-row-id', subject: name, exposure: 'profile bundle 列表重复', evidence: { value: name, redacted: false } })
        else seenIds.set(name, profileDir)
      }
    }
    const deps = pkg?.dependencies ?? {}
    for (const [name, spec] of Object.entries(deps)) {
      const source = classifySource(spec)
      if (source.kind === 'git' && source.pinned !== true) addFinding(findings, { code: 'plugin-unpinned-git', subject: name, exposure: 'Git 依赖未固定 commit/tag', evidence: { value: String(spec).slice(0, 80), redacted: true } })
      if (source.kind === 'link' || source.kind === 'file' || source.kind === 'workspace') addFinding(findings, { code: 'plugin-workspace-runtime', subject: name, exposure: '运行依赖 link/file/workspace，环境相关且难以审计', evidence: { value: String(spec).slice(0, 80), redacted: true } })
      const candidates = [path.join(profileDir, 'node_modules', name), path.join(ctx.root, 'profiles', 'node_modules', name), path.join(ctx.root, 'node_modules', name)]
      let dir
      for (const candidate of candidates) {
        const real = await realpathSafe(candidate)
        if (real !== null && await lstatSafe(path.join(real, 'package.json')) !== null) { dir = real; break }
      }
      if (dir === undefined) {
        if (!name.startsWith('@deepseek-ai/dsh')) addFinding(findings, { code: 'plugin-unresolved', subject: name, exposure: '依赖无法在 profile/node_modules 中解析', confidence: 'high' })
        continue
      }
      const installed = await readPackageJson(dir)
      if (installed === null) { addFinding(findings, { code: 'plugin-unresolved', subject: name, exposure: 'package.json 不可读' }); continue }
      if (typeof installed.name === 'string' && installed.name !== name) addFinding(findings, { code: 'plugin-package-mismatch', subject: name, exposure: `依赖名与包名不一致: ${installed.name}`, evidence: { value: `${name} vs ${installed.name}`, redacted: false }, confidence: 'high' })
      if (name.startsWith('@deepseek-ai/') && !/deepseek-ai/i.test(String(installed.repository?.url ?? installed.repository ?? ''))) addFinding(findings, { code: 'plugin-official-scope-misuse', subject: name, exposure: '第三方包使用 @deepseek-ai/ 官方 scope', confidence: 'high' })
      const scripts = installed.scripts ?? {}
      const lifecycle = ['preinstall', 'install', 'postinstall'].filter(key => typeof scripts[key] === 'string' && scripts[key].trim() !== '')
      if (lifecycle.length > 0) addFinding(findings, { code: 'install-script', subject: name, exposure: `声明安装期脚本: ${lifecycle.join(', ')}`, evidence: { value: lifecycle.join(','), redacted: false }, confidence: 'high' })
      const { files } = await walkFiles(dir, { maxDepth: 2, maxFiles: 200, accept: file => /\.(pem|key|p12|pfx|keystore)$/i.test(file) || file.endsWith('.env') || file.endsWith('id_rsa') })
      if (files.length > 0) addFinding(findings, { code: 'secret-like-file', subject: name, exposure: '插件包携带疑似秘密文件', evidence: { path: redactPath(files[0].path, ctx.root, ctx.home), redacted: true } })
      if (ctx.includeSourceScan) {
        const sources = await walkFiles(dir, { maxDepth: 3, maxFiles: 300, accept: file => /\.(ts|js|mjs|cjs|tsx|jsx)$/.test(file) })
        for (const source of sources) {
          const read = await readTextCapped(source.path, MAX_CONFIG_BYTES)
          if (read.kind !== 'ok') continue
          for (const [code, regex] of [
            ['dynamic-code-execution', /\beval\s*\(|\bnew\s+Function\s*\(|\bvm\.(?:runInThisContext|runInNewContext|createScript)/],
            ['process-execution-capability', /child_process|\b\.spawn\s*\(|\b\.exec(?:File)?\s*\(|\bnew\s+Worker\s*\(/],
            ['network-capability', /\bfrom\s+['"](?:node:)?(?:net|http|https|dgram)['"]|\bfetch\s*\(|\bnew\s+WebSocket\s*\(/],
          ]) {
            if (regex.test(read.text)) addFinding(findings, { code, subject: `${name}:${path.relative(dir, source.path)}`, exposure: '源码包含相应能力，需人工确认用途（能力≠恶意）', evidence: { path: redactPath(source.path, ctx.root, ctx.home), redacted: true } })
          }
        }
      }
    }
    const patchRead = await readTextCapped(path.join(profileDir, 'cordis.patch.yml'), MAX_CONFIG_BYTES)
    if (patchRead.kind === 'ok') {
      const seen = new Set()
      for (const section of parsePatchText(patchRead.text)) {
        if (section.op !== 'insert') continue
        for (const row of section.entries) {
          if (row.id === '') continue
          if (seen.has(row.id)) addFinding(findings, { code: 'duplicate-row-id', subject: row.id, exposure: 'profile patch 的 insert 段重复 row id', evidence: { value: row.id, redacted: false } })
          seen.add(row.id)
        }
      }
    }
  }
  for (const code of ['plugin-unresolved', 'plugin-unpinned-git', 'plugin-workspace-runtime', 'plugin-package-mismatch', 'plugin-official-scope-misuse', 'install-script', 'secret-like-file']) {
    addCheck(checks, code, findings.some(item => item.code === code) ? 'finding' : 'pass', '(plugins)')
  }
  return { findings, checks, truncated: false }
}

function sessionFiles(root) {
  return walkFiles(root, { maxDepth: 2, maxFiles: 1000, accept: file => /(?:session\.v?\d*\.?jsonl(?:\.zstd)?|\.tmp(?:\.zstd)?|\.zst)$/.test(file) })
}

async function findSymlinks(root, depth = 0) {
  const found = []
  if (depth > 2) return found
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = path.join(root, entry.name)
    const info = await lstatSafe(full)
    if (info === null) continue
    if (info.isSymbolicLink()) found.push(full)
    else if (info.isDirectory()) found.push(...await findSymlinks(full, depth + 1))
  }
  return found
}

async function scanSessions(ctx) {
  throwIfAborted(ctx.signal)
  const findings = []
  const checks = []
  const root = path.join(ctx.root, 'sessions')
  const rootInfo = await lstatSafe(root)
  if (rootInfo === null || !rootInfo.isDirectory()) {
    addCheck(checks, 'session-root-permissions', 'skipped', '(sessions)', { skipReason: 'not-applicable', reason: 'sessions root does not exist' })
    return { findings, checks, truncated: false }
  }
  const perm = posixModeIssues(rootInfo, 'sessions')
  if (!perm.supported) addCheck(checks, 'session-root-permissions', 'skipped', '(sessions)', { skipReason: 'platform', reason: perm.reason })
  else if (perm.issues.length > 0) {
    addFinding(findings, { code: 'session-root-permissions', subject: '(sessions)', exposure: perm.issues.map(item => item.detail).join('; '), evidence: { path: redactPath(root, ctx.root, ctx.home), redacted: true } })
    addCheck(checks, 'session-root-permissions', 'finding', '(sessions)')
  } else addCheck(checks, 'session-root-permissions', 'pass', '(sessions)')
  const symlinks = await findSymlinks(root)
  for (const link of symlinks) addFinding(findings, { code: 'session-symlink', subject: path.relative(root, link).replaceAll('\\', '/'), exposure: 'sessions 下存在 symlink/junction', evidence: { path: redactPath(link, ctx.root, ctx.home), redacted: true } })
  addCheck(checks, 'session-symlink', symlinks.length > 0 ? 'finding' : 'pass', '(sessions)')
  const { files, truncated } = await sessionFiles(root)
  let sessionCount = 0
  let permissionFinding = false
  for (const file of files) {
    const rel = path.relative(root, file.path).replaceAll('\\', '/')
    if (file.path.endsWith('.tmp') || file.path.endsWith('.tmp.zstd')) {
      addFinding(findings, { code: 'session-temp-residue', subject: rel, exposure: '临时/残留文件', evidence: { path: redactPath(file.path, ctx.root, ctx.home), redacted: true } })
      continue
    }
    sessionCount += 1
    const filePerm = posixModeIssues(file.stat, 'session')
    if (filePerm.supported && filePerm.issues.length > 0) {
      permissionFinding = true
      addFinding(findings, { code: 'session-file-permissions', subject: rel, exposure: filePerm.issues.map(item => item.detail).join('; '), evidence: { path: redactPath(file.path, ctx.root, ctx.home), redacted: true } })
    }
    const read = await readFileCapped(file.path, MAX_CONFIG_BYTES, { signal: ctx.signal })
    if (read.kind !== 'ok') continue
    const scan = scanZstdFrames(read.buffer)
    if (scan.error === 'not-zstd') addFinding(findings, { code: 'session-non-zstd', subject: rel, exposure: '预期 zstd 的会话文件不是 zstd', evidence: { path: redactPath(file.path, ctx.root, ctx.home), redacted: true } })
    else if (scan.error === 'truncated') addFinding(findings, { code: 'session-torn-frame', subject: rel, exposure: '会话 frame 在 EOF 处截断', evidence: { path: redactPath(file.path, ctx.root, ctx.home), redacted: true } })
  }
  if (sessionCount === 0) addCheck(checks, 'session-torn-frame', 'skipped', '(sessions)', { skipReason: 'not-applicable', reason: 'no session files' })
  else addCheck(checks, 'session-torn-frame', findings.some(item => item.code === 'session-torn-frame') ? 'finding' : 'pass', '(sessions)')
  if (!sessionCount) addCheck(checks, 'session-file-permissions', 'skipped', '(sessions)', { skipReason: 'not-applicable' })
  else if (process.platform === 'win32') addCheck(checks, 'session-file-permissions', 'skipped', '(sessions)', { skipReason: 'platform', reason: 'POSIX mode is unavailable on Windows' })
  else addCheck(checks, 'session-file-permissions', permissionFinding ? 'finding' : 'pass', '(sessions)')
  return { findings, checks, truncated }
}

async function scanNetwork(ctx) {
  throwIfAborted(ctx.signal)
  const findings = []
  const checks = []
  const discovery = await discoverConfigFiles(ctx.root, { profile: ctx.profile, signal: ctx.signal })
  let listen = false
  let auth = false
  for (const file of discovery.files) {
    const read = await readTextCapped(file.path, MAX_CONFIG_BYTES, { signal: ctx.signal })
    if (read.kind !== 'ok') continue
    const text = read.text
    for (const match of text.matchAll(/^\s*host:\s*(\S+)/gm)) {
      const value = match[1].replace(/^['"]|['"]$/g, '')
      if (isWildcardHost(value)) {
        listen = true
        addFinding(findings, { code: 'listen-all-interfaces', subject: file.rel, exposure: '配置绑定所有接口', evidence: { value, redacted: false } })
        if (!/tls\s*:/.test(text)) addFinding(findings, { code: 'webserver-plaintext-external', subject: file.rel, exposure: '全接口监听未发现 TLS 配置', evidence: { value, redacted: false } })
      } else if (!isLoopbackHost(value)) {
        listen = true
        addFinding(findings, { code: 'webserver-non-loopback', subject: file.rel, exposure: 'webserver 绑定非 loopback 地址', evidence: { value, redacted: false } })
        if (!/tls\s*:/.test(text)) addFinding(findings, { code: 'webserver-plaintext-external', subject: file.rel, exposure: '非 loopback 监听未发现 TLS 配置', evidence: { value, redacted: false } })
      }
    }
    if (/auth\s*:\s*(?:true|required|basic|bearer)/i.test(text)) auth = true
    if (/origin\s*:\s*['"]\*['"]/.test(text)) addFinding(findings, { code: 'weak-cors', subject: file.rel, exposure: 'CORS 允许任意 origin', evidence: { value: '*', redacted: false } })
    const urls = new Set([...text.matchAll(URL_RE)].map(match => match[0]))
    for (const raw of urls) {
      let url
      try { url = new URL(raw) } catch { continue }
      if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) addFinding(findings, { code: 'plaintext-http-external', subject: file.rel, exposure: '外部 URL 使用明文 HTTP', evidence: { value: displayUrl(raw), redacted: true } })
      if (/discovery|model/i.test(raw) && !isLoopbackHost(url.hostname) && !ctx.allowedEndpoints.some(entry => raw.startsWith(entry))) addFinding(findings, { code: 'external-model-discovery', subject: file.rel, exposure: 'model discovery 指向非 allowlist 外部目标', evidence: { value: displayUrl(raw), redacted: true } })
    }
  }
  if (listen) {
    addFinding(findings, { code: 'missing-auth-on-exposed-service', severity: auth ? 'medium' : 'high', subject: '(webserver)', exposure: auth ? '非 loopback 暴露；发现认证配置，仍需确认' : '非 loopback 暴露且未发现认证证据' })
    addCheck(checks, 'listen-all-interfaces', findings.some(item => item.code === 'listen-all-interfaces') ? 'finding' : 'pass', '(network)')
    addCheck(checks, 'missing-auth-on-exposed-service', auth ? 'pass' : 'finding', '(network)')
  } else {
    addCheck(checks, 'listen-all-interfaces', 'skipped', '(network)', { skipReason: 'not-applicable', reason: 'no listener config found' })
    addCheck(checks, 'missing-auth-on-exposed-service', 'skipped', '(network)', { skipReason: 'not-applicable', reason: 'no listener config found' })
  }
  for (const code of ['plaintext-http-external', 'external-model-discovery', 'weak-cors']) addCheck(checks, code, findings.some(item => item.code === code) ? 'finding' : 'pass', '(network)')
  return { findings, checks, truncated: false }
}

async function scanMcp(ctx) {
  throwIfAborted(ctx.signal)
  const findings = []
  const checks = []
  const discovery = await discoverConfigFiles(ctx.root, { profile: ctx.profile, signal: ctx.signal })
  const patches = discovery.files.filter(file => file.kind === 'patch')
  let rows = 0
  let stdio = 0
  let plaintext = 0
  let headers = 0
  for (const file of patches) {
    throwIfAborted(ctx.signal)
    const read = await readTextCapped(file.path, MAX_CONFIG_BYTES, { signal: ctx.signal })
    if (read.kind !== 'ok') continue
    const blocks = []
    let current
    for (const line of read.text.split('\n')) {
      const row = /^(\s*)-\s+id:\s*(.+)$/.exec(line)
      if (row !== null && row[1].length >= 2) {
        current = { id: stripQuotes(row[2]), lines: [] }
        blocks.push(current)
        continue
      }
      if (current !== undefined) current.lines.push(line)
    }
    for (const block of blocks) {
      const name = block.lines.map(line => /^\s*name:\s*(.+)$/.exec(line)?.[1]).find(value => value !== undefined)?.trim() ?? ''
      if (!/mcp/i.test(name) && !/mcp/i.test(block.id)) continue
      rows += 1
      const transport = block.lines.map(line => /^\s*transport:\s*(.+)$/.exec(line)?.[1]).find(value => value !== undefined)?.trim() ?? ''
      const command = block.lines.map(line => /^\s*command:\s*(.+)$/.exec(line)?.[1]).find(value => value !== undefined)?.trim() ?? ''
      const url = block.lines.map(line => /^\s*url:\s*(.+)$/.exec(line)?.[1]).find(value => value !== undefined)?.trim() ?? ''
      const hasHeaders = block.lines.some(line => /^\s*headers:\s*/.test(line)) || block.lines.some(line => /^\s*-\s*['"]?[A-Za-z0-9_-]+['"]?\s*:/.test(line))
      const subject = `${file.rel}:${block.id}`
      if (command !== '') {
        stdio += 1
        addFinding(findings, { code: 'mcp-stdio-command', subject, exposure: `MCP stdio command: ${path.basename(stripQuotes(command))}`, evidence: { path: redactPath(file.path, ctx.root, ctx.home), redacted: true } })
      }
      if (url !== '') {
        const value = stripQuotes(url)
        try {
          const parsed = new URL(value)
          if (parsed.protocol === 'http:' && !isLoopbackHost(parsed.hostname)) {
            plaintext += 1
            addFinding(findings, { code: 'mcp-plaintext-external', subject, exposure: 'MCP remote endpoint 使用明文 HTTP', evidence: { value: displayUrl(value), redacted: true } })
          }
        } catch { /* malformed URL is reported by the config scanner */ }
      }
      if (hasHeaders) {
        headers += 1
        addFinding(findings, { code: 'mcp-auth-header', subject, exposure: 'MCP remote endpoint 配置了请求头（值不输出）', evidence: { path: redactPath(file.path, ctx.root, ctx.home), redacted: true } })
      }
      void transport
    }
  }
  if (rows === 0) {
    for (const code of ['mcp-stdio-command', 'mcp-plaintext-external', 'mcp-auth-header']) addCheck(checks, code, 'skipped', '(mcp)', { skipReason: 'not-applicable', reason: 'no MCP client rows' })
  } else {
    addCheck(checks, 'mcp-stdio-command', stdio > 0 ? 'finding' : 'pass', '(mcp)')
    addCheck(checks, 'mcp-plaintext-external', plaintext > 0 ? 'finding' : 'pass', '(mcp)')
    addCheck(checks, 'mcp-auth-header', headers > 0 ? 'finding' : 'pass', '(mcp)')
  }
  return { findings, checks, truncated: false }
}

async function scanSkills(ctx) {
  throwIfAborted(ctx.signal)
  const findings = []
  const checks = []
  const root = path.join(ctx.root, 'skills')
  const info = await lstatSafe(root)
  if (info === null || !info.isDirectory()) {
    addCheck(checks, 'skill-invalid-frontmatter', 'skipped', '(skills)', { skipReason: 'not-applicable', reason: 'skills root does not exist' })
    addCheck(checks, 'skill-duplicate-name', 'skipped', '(skills)', { skipReason: 'not-applicable', reason: 'skills root does not exist' })
    addCheck(checks, 'skill-script-capability', 'skipped', '(skills)', { skipReason: 'not-applicable', reason: 'skills root does not exist' })
    return { findings, checks, truncated: false }
  }
  const { files, truncated } = await walkFiles(root, { maxDepth: 4, maxFiles: 1000, signal: ctx.signal })
  const skillFiles = files.filter(file => path.basename(file.path) === 'SKILL.md')
  const names = new Map()
  let invalid = 0
  let scriptHits = 0
  for (const skill of skillFiles) {
    throwIfAborted(ctx.signal)
    const read = await readTextCapped(skill.path, MAX_CONFIG_BYTES, { signal: ctx.signal })
    if (read.kind !== 'ok') continue
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read.text)?.[1] ?? ''
    const name = /^name:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim()
    const description = /^description:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim()
    if (name === undefined || description === undefined || name === '' || description === '') {
      invalid += 1
      addFinding(findings, { code: 'skill-invalid-frontmatter', subject: path.relative(root, skill.path).replaceAll('\\', '/'), exposure: 'SKILL.md frontmatter 缺 name 或 description', evidence: { path: redactPath(skill.path, ctx.root, ctx.home), redacted: true } })
    } else {
      const list = names.get(name) ?? []
      list.push(skill.path)
      names.set(name, list)
    }
    const dir = path.dirname(skill.path)
    const scripts = files.filter(file => isWithinPath(dir, file.path) && /\.(?:js|mjs|cjs|ts|sh|bash|py|ps1)$/i.test(file.path))
    for (const script of scripts) {
      const scriptRead = await readTextCapped(script.path, MAX_CONFIG_BYTES, { signal: ctx.signal })
      if (scriptRead.kind !== 'ok') continue
      if (/\b(?:child_process|execSync|execFileSync|spawnSync)\b|\b(?:fetch|curl|wget)\b|\beval\s*\(|\bnew\s+Function\s*\(/.test(scriptRead.text)) {
        scriptHits += 1
        addFinding(findings, { code: 'skill-script-capability', subject: path.relative(root, script.path).replaceAll('\\', '/'), exposure: '技能脚本包含进程/网络/动态执行能力，需人工确认用途', evidence: { path: redactPath(script.path, ctx.root, ctx.home), redacted: true } })
      }
    }
  }
  for (const [name, paths] of names) {
    if (paths.length > 1) addFinding(findings, { code: 'skill-duplicate-name', subject: name, exposure: `技能 name 重复 ${paths.length} 次`, evidence: { paths: paths.map(item => redactPath(item, ctx.root, ctx.home)), redacted: true } })
  }
  addCheck(checks, 'skill-invalid-frontmatter', invalid > 0 ? 'finding' : skillFiles.length === 0 ? 'skipped' : 'pass', '(skills)', skillFiles.length === 0 ? { skipReason: 'not-applicable', reason: 'no SKILL.md' } : {})
  addCheck(checks, 'skill-duplicate-name', findings.some(item => item.code === 'skill-duplicate-name') ? 'finding' : 'pass', '(skills)')
  addCheck(checks, 'skill-script-capability', scriptHits > 0 ? 'finding' : 'pass', '(skills)')
  return { findings, checks, truncated }
}

async function scanLogs(ctx) {
  throwIfAborted(ctx.signal)
  const findings = []
  const checks = []
  const root = path.join(ctx.root, 'logs')
  const info = await lstatSafe(root)
  if (info === null || !info.isDirectory()) {
    addCheck(checks, 'secret-in-log', 'skipped', '(logs)', { skipReason: 'not-applicable', reason: 'logs root does not exist' })
    return { findings, checks, truncated: false }
  }
  const { files, truncated } = await walkFiles(root, { maxDepth: 2, maxFiles: 500, signal: ctx.signal })
  let hitCount = 0
  for (const file of files) {
    throwIfAborted(ctx.signal)
    const read = await readTextCapped(file.path, MAX_CONFIG_BYTES, { signal: ctx.signal })
    if (read.kind !== 'ok') continue
    for (const hit of scanSecrets(read.text)) {
      hitCount += 1
      const rel = path.relative(ctx.root, file.path).replaceAll('\\', '/')
      addFinding(findings, {
        code: 'secret-in-log',
        subject: rel,
        exposure: `日志中发现 ${hit.kind} 疑似秘密`,
        evidence: ctx.redactor.evidence(hit, redactPath(file.path, ctx.root, ctx.home)),
        confidence: hit.kind === 'api-key' ? 'high' : 'medium',
      })
    }
  }
  addCheck(checks, 'secret-in-log', hitCount > 0 ? 'finding' : files.length === 0 ? 'skipped' : 'pass', '(logs)', files.length === 0 ? { skipReason: 'not-applicable', reason: 'no log files' } : {})
  return { findings, checks, truncated }
}

function normalizeState(result) {
  return { findings: result.findings, checks: result.checks, truncated: result.truncated === true }
}

async function runScanner(fn, ctx) {
  try { return normalizeState(await fn(ctx)) } catch (error) {
    if (error instanceof AbortedError) throw error
    return {
      findings: [finding({ code: 'internal-error', severity: 'info', category: 'config', subject: `action:${ctx.action}`, exposure: `scanner failed: ${safeErrorMessage(error, ctx.root, ctx.home)}`, recommendation: suggestionFor('internal-error'), confidence: 'low' })],
      checks: [check({ code: 'internal-error', state: 'error', subject: `action:${ctx.action}`, severity: 'info' })],
      truncated: false,
    }
  }
}

export async function runSecurityAudit(args, options = {}) {
  const action = String(args.action ?? '')
  const allowed = ['scan_config', 'scan_plugins', 'scan_sessions', 'scan_network', 'scan_logs', 'scan_skills', 'scan_mcp', 'report', 'rules']
  if (!allowed.includes(action)) throw new Error(`security_audit: unknown action "${action}"`)
  if (action === 'rules') return { tool: 'security_audit', action: 'rules', platform: process.platform, rules: SECURITY_RULES.map(rule => ({ ...rule })) }
  const fixedRoot = await realpathSafe(options.fixedRoot ?? resolveDshHome()) ?? (options.fixedRoot ?? resolveDshHome())
  let root = fixedRoot
  if (typeof args.root === 'string' && args.root !== '') {
    const real = await realpathSafe(args.root)
    if (real === null) throw new Error('security_audit: root does not exist or cannot be resolved')
    const allowedRoots = (options.allowedRoots ?? []).map(value => path.resolve(value))
    if (real !== fixedRoot && !allowedRoots.includes(real)) throw new Error('security_audit: root is not $DSH_HOME and not in allowedRoots')
    root = real
  }
  const profile = args.profile
  if (profile !== undefined && !/^[A-Za-z0-9._-]{1,64}$/.test(profile)) throw new Error('security_audit: invalid profile name')
  const ctx = {
    action,
    root,
    home: options.home ?? os.homedir(),
    fixedRoot,
    profile,
    strict: args.strict === true,
    detail: args.detail !== false,
    includeSourceScan: args.includeSourceScan === true,
    allowedEndpoints: options.allowedEndpoints ?? [],
    signal: options.signal,
    redactor: new Redactor(),
  }
  const scanners = action === 'report' ? [scanConfig, scanPlugins, scanSessions, scanNetwork, scanLogs, scanSkills, scanMcp]
    : action === 'scan_config' ? [scanConfig]
    : action === 'scan_plugins' ? [scanPlugins]
    : action === 'scan_sessions' ? [scanSessions]
    : action === 'scan_network' ? [scanNetwork]
    : action === 'scan_logs' ? [scanLogs]
    : action === 'scan_skills' ? [scanSkills]
    : [scanMcp]
  const results = []
  for (const scanner of scanners) {
    throwIfAborted(ctx.signal)
    results.push(await runScanner(scanner, ctx))
  }
  const report = buildReport({
    tool: 'security_audit',
    dshVersion: options.dshVersion,
    platform: process.platform,
    scope: { kind: 'home', root: redactPath(root, fixedRoot, ctx.home) },
    strict: ctx.strict,
    findings: results.flatMap(result => result.findings),
    checks: results.flatMap(result => result.checks),
    truncated: results.some(result => result.truncated),
    maxFindings: options.maxFindings,
    limits: { filesScanned: 0, bytesRead: 0 },
  })
  const detail = typeof args.detail === 'boolean' ? (args.detail ? 'standard' : 'summary') : (options.detail ?? 'summary')
  return applyDetail(report, detail)
}

/**
 * plugin_check: read-only DSH plugin repository health checker.
 * @module dsh-runtime-doctor/tools/plugin-check
 */
import path from 'node:path'
import { access, readdir } from 'node:fs/promises'
import { isWithinPath, lstatSafe, readTextCapped, resolveContained, throwIfAborted, walkFiles } from '../core/fs-safe.js'
import { evaluateCompatibility } from '../core/compat.js'
import { suggestionFor } from '../core/report.js'

const MAX_CONFIG_BYTES = 1024 * 1024
const MAX_README_BYTES = 512 * 1024
const MAX_REPOS = 50
const CORE_ROWS = new Set(['tools', 'session', 'llm', 'web', 'permission'])
const NPM_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/

export const PLUGIN_CHECK_RULES = [
  { code: 'no-manifest', severity: 'error', description: 'package.json 缺失或非法', appliesTo: ['bundle', 'tool-bundle', 'registry'] },
  { code: 'invalid-name-format', severity: 'error', description: 'name 不符合 npm 包名格式', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'non-org-recommended-name', severity: 'warning', description: 'name 合法但不在推荐组织范围', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'missing-main-or-types', severity: 'error', description: 'main/types 缺失或指向不存在文件', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'incomplete-files', severity: 'warning', description: 'files 未覆盖入口或 patch', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'missing-peer', severity: 'warning', description: 'peerDependencies 缺 cordis/dsh-tools', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'no-bundle-decl', severity: 'warning', description: '缺 dsh.bundle.patch 声明或目标无效', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'no-patch', severity: 'error', description: '声明的 patch 文件缺失', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'malformed-patch', severity: 'error', description: 'patch 结构非法或条目缺 id', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'patch-name-mismatch', severity: 'error', description: 'tool-bundle 的 patch name 与包名不一致', appliesTo: ['tool-bundle'] },
  { code: 'duplicate-row-id', severity: 'error', description: '同一 patch 内重复 row id', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'core-row-id', severity: 'error', description: 'patch 使用官方核心 row id', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'invalid-engines-dsh', severity: 'error', description: 'engines.dsh 不是合法 semver range', appliesTo: ['bundle', 'tool-bundle', 'registry'] },
  { code: 'incompatible-dsh', severity: 'error', description: '插件声明的 DSH 版本不满足当前 runtime', appliesTo: ['bundle', 'tool-bundle', 'registry'] },
  { code: 'no-source-entry', severity: 'error', description: 'tool-bundle 缺 src/index.ts', appliesTo: ['tool-bundle'] },
  { code: 'no-tsconfig', severity: 'error', description: 'tool-bundle 缺 tsconfig.json', appliesTo: ['tool-bundle'] },
  { code: 'missing-ts-ext-imports', severity: 'error', description: '使用 .ts 相对导入但缺 allowImportingTsExtensions', appliesTo: ['tool-bundle'] },
  { code: 'missing-rewrite-imports', severity: 'error', description: '缺 rewriteRelativeImportExtensions', appliesTo: ['tool-bundle'] },
  { code: 'stale-ts-imports', severity: 'error', description: 'lib/入口产物残留 .ts 相对导入', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'no-build-script', severity: 'warning', description: '缺 build/prepare/prepack', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'no-build-entry', severity: 'error', description: '入口缺失且无可执行构建脚本', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'missing-profile-install-example', severity: 'warning', description: 'README 缺 dsh plugin --profile add 示例', appliesTo: ['bundle', 'tool-bundle', 'collection'] },
  { code: 'manual-install-only', severity: 'warning', description: '无法通过标准 Profile Bundle 安装', appliesTo: ['bundle', 'tool-bundle'] },
  { code: 'core-modification-required', severity: 'warning', description: '默认流程要求修改 DSH 核心', appliesTo: ['bundle', 'tool-bundle', 'collection'] },
  { code: 'malformed-registry-manifest', severity: 'error', description: 'dsh.plugin.json 缺失或非法', appliesTo: ['registry'] },
  { code: 'invalid-registry-id', severity: 'error', description: 'registry id 格式非法', appliesTo: ['registry'] },
  { code: 'registry-main-missing', severity: 'error', description: 'registry main 缺失或无效', appliesTo: ['registry'] },
  { code: 'malformed-skill', severity: 'warning', description: 'SKILL.md 缺失或缺 frontmatter 字段', appliesTo: ['skill'] },
  { code: 'malformed-collection', severity: 'warning', description: 'catalog.json 缺失或结构非法', appliesTo: ['collection'] },
  { code: 'unsupported-kind', severity: 'warning', description: '仓库形态无法识别，已跳过详细检查', appliesTo: ['infra', 'unknown'] },
  { code: 'scan-truncated', severity: 'info', description: '扫描超过预算被截断', appliesTo: ['bundle', 'tool-bundle'] },
]

function issue(code, severity, detail) { return { code, severity, detail } }
async function exists(file) { try { await access(file); return true } catch { return false } }
async function readJson(file) {
  const read = await readTextCapped(file, MAX_CONFIG_BYTES)
  if (read.kind !== 'ok') return { ok: false, reason: read.kind }
  try { return { ok: true, value: JSON.parse(read.text) } } catch { return { ok: false, reason: 'invalid-json' } }
}
function stripJsonComments(text) {
  let out = ''
  let inString = false
  let escaped = false
  let lineComment = false
  let blockComment = false
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]
    const n = text[i + 1]
    if (lineComment) { if (c === '\n') { lineComment = false; out += c } continue }
    if (blockComment) { if (c === '*' && n === '/') { blockComment = false; i += 1 } continue }
    if (!inString && c === '/' && n === '/') { lineComment = true; i += 1; continue }
    if (!inString && c === '/' && n === '*') { blockComment = true; i += 1; continue }
    out += c
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
  }
  return out
}
async function readJsonc(file) {
  const read = await readTextCapped(file, MAX_CONFIG_BYTES)
  if (read.kind !== 'ok') return null
  try { return JSON.parse(stripJsonComments(read.text)) } catch { return null }
}
function stripInlineComment(line) {
  let single = false
  let double = false
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i]
    if (c === "'" && !double) single = !single
    else if (c === '"' && !single) double = !double
    else if (c === '#' && !single && !double && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd()
  }
  return line.trimEnd()
}
function stripQuotes(value) {
  const m = /^(['"])(.*)\1$/.exec(value.trim())
  return m ? m[2] : value.trim()
}

export function parsePatchText(text) {
  const sections = []
  let current
  let entry
  let configIndent = -1
  for (const raw of String(text).split('\n')) {
    const line = stripInlineComment(raw)
    if (line.trim() === '') continue
    const indent = line.length - line.trimStart().length
    const content = line.trim()
    if (configIndent >= 0 && indent > configIndent) continue
    configIndent = -1
    if (indent === 0 && /^- insert:$/.test(content)) {
      current = { op: 'insert', entries: [], errors: [] }
      sections.push(current)
      entry = undefined
      continue
    }
    if (indent === 0 && /^- id:/.test(content)) {
      current = { op: 'update', entries: [], errors: [] }
      sections.push(current)
      entry = { id: stripQuotes(content.slice(5)), name: '', fields: [] }
      current.entries.push(entry)
      continue
    }
    if (current === undefined) continue
    if (content.startsWith('- ')) {
      entry = { id: '', name: '', fields: [] }
      current.entries.push(entry)
      const pair = /^- ([A-Za-z][\w-]*):\s*(.*)$/.exec(content)
      if (pair !== null) {
        const key = pair[1]
        const value = stripQuotes(pair[2])
        if (key === 'id') entry.id = value
        else if (key === 'name') entry.name = value
        else entry.fields.push(key)
        if (key === 'config' && value === '') configIndent = indent
      }
      continue
    }
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(content)
    if (pair === null) { current.errors.push(`unparseable line: ${content.slice(0, 40)}`); continue }
    if (entry === undefined) { entry = { id: '', name: '', fields: [] }; current.entries.push(entry) }
    const key = pair[1]
    const value = stripQuotes(pair[2])
    if (key === 'id') entry.id = value
    else if (key === 'name') entry.name = value
    else entry.fields.push(key)
    if (key === 'config' && value === '') configIndent = indent
  }
  for (const section of sections) for (const row of section.entries) if (row.id === '') section.errors.push('entry missing id')
  return sections
}

async function detectKind(dir, pkg) {
  const hasPkg = await exists(path.join(dir, 'package.json'))
  const hasRegistry = await exists(path.join(dir, 'dsh.plugin.json'))
  const hasSkill = await exists(path.join(dir, 'SKILL.md'))
  const hasCatalog = await exists(path.join(dir, 'catalog.json'))
  const patch = pkg?.dsh?.bundle?.patch
  const bundleDecl = typeof patch === 'string' || (Array.isArray(patch) && patch.length > 0)
  if (hasPkg && pkg === null) return 'bundle'
  if (hasRegistry && !bundleDecl) return 'registry'
  if (hasSkill && pkg === null) return 'skill'
  if (hasCatalog && pkg === null) return 'collection'
  if (pkg === null) return 'unknown'
  if (!bundleDecl && (typeof pkg.main !== 'string' || pkg.main === '')) return 'infra'
  if (bundleDecl) {
    const src = path.join(dir, 'src', 'index.ts')
    if (await exists(src)) {
      const read = await readTextCapped(src, MAX_CONFIG_BYTES)
      if (read.kind === 'ok' && /@deepseek-ai\/dsh-tools|\bdefineTool\b|\bctx\.tools\.register\b/.test(read.text)) return 'tool-bundle'
    }
    return 'bundle'
  }
  return 'bundle'
}

function npmNameRecommendation(name) {
  return name.startsWith('@deepseek-ai/') || name.startsWith('@dsh-external/') || name.startsWith('@omdsh/') || name.startsWith('@omdsh-dev/') || name.startsWith('dsh-')
}

async function checkManifest(dir, pkg, kind, runtimeVersion, issues) {
  if (pkg === null) { issues.push(issue('no-manifest', 'error', 'package.json 缺失或非法 JSON')); return { patchFiles: [] } }
  const name = pkg.name
  if (typeof name !== 'string' || !NPM_NAME_RE.test(name)) issues.push(issue('invalid-name-format', 'error', `name 不符合 npm 包名规则: ${String(name)}`))
  else if (!npmNameRecommendation(name)) issues.push(issue('non-org-recommended-name', 'warning', `name 不在推荐组织范围: ${name}`))
  for (const key of ['main', 'types']) {
    const value = pkg[key]
    if (typeof value !== 'string' || value === '') { issues.push(issue('missing-main-or-types', 'error', `${key} 未声明`)); continue }
    try { await resolveContained(dir, value) } catch { issues.push(issue('missing-main-or-types', 'error', `${key} 指向不存在/越界文件: ${value}`)) }
  }
  const files = pkg.files
  if (!Array.isArray(files)) issues.push(issue('incomplete-files', 'warning', 'files 未声明，发布 tarball 可能缺入口'))
  else {
    const covers = value => {
      const norm = String(value).split(path.sep).join('/').replace(/^\.\//, '')
      return files.some(entry => {
        const f = String(entry).split(path.sep).join('/').replace(/\/$/, '')
        return f === norm || norm.startsWith(`${f}/`)
      })
    }
    if (typeof pkg.main === 'string' && !covers(pkg.main)) issues.push(issue('incomplete-files', 'warning', `files 未覆盖 main: ${pkg.main}`))
    const patch = pkg.dsh?.bundle?.patch
    for (const file of typeof patch === 'string' ? [patch] : Array.isArray(patch) ? patch : []) if (!covers(file)) issues.push(issue('incomplete-files', 'warning', `files 未覆盖 patch: ${file}`))
  }
  const peers = pkg.peerDependencies
  if (peers === null || typeof peers !== 'object') issues.push(issue('missing-peer', 'warning', 'peerDependencies 未声明'))
  else {
    if (!Object.hasOwn(peers, '@deepseek-ai/cordis') && !Object.hasOwn(peers, 'cordis')) issues.push(issue('missing-peer', 'warning', 'peerDependencies 缺 @deepseek-ai/cordis'))
    if (!Object.hasOwn(peers, '@deepseek-ai/dsh-tools')) issues.push(issue('missing-peer', 'warning', 'peerDependencies 缺 @deepseek-ai/dsh-tools'))
  }
  const patchDecl = pkg.dsh?.bundle?.patch
  const patchFiles = []
  if (patchDecl === undefined) issues.push(issue('no-bundle-decl', 'warning', '缺少 dsh.bundle.patch 声明'))
  else {
    const list = typeof patchDecl === 'string' ? [patchDecl] : Array.isArray(patchDecl) ? patchDecl : null
    if (list === null || list.length === 0 || list.some(file => typeof file !== 'string' || file.trim() === '')) issues.push(issue('no-bundle-decl', 'error', 'dsh.bundle.patch 必须是 string 或非空 string[]'))
    else for (const file of list) {
      try { await resolveContained(dir, file); patchFiles.push(file) } catch { issues.push(issue('no-patch', 'error', `声明的 patch 文件不存在/越界: ${file}`)) }
    }
  }
  if (pkg.engines?.dsh !== undefined) {
    if (typeof pkg.engines.dsh !== 'string' || pkg.engines.dsh.trim() === '') issues.push(issue('invalid-engines-dsh', 'error', 'engines.dsh 必须是非空 string'))
    else if (!/^[<>=^~*\d\s.a-zA-ZXx|-]+$/.test(pkg.engines.dsh)) issues.push(issue('invalid-engines-dsh', 'error', `engines.dsh 不是可识别的 semver range: ${pkg.engines.dsh}`))
  }
  const compatibility = evaluateCompatibility(pkg, runtimeVersion)
  if (compatibility !== undefined) issues.push(issue('incompatible-dsh', 'error', `不满足当前 DSH ${runtimeVersion}: ${JSON.stringify(compatibility.requirements)}`))
  if (kind === 'tool-bundle') {
    if (!(await exists(path.join(dir, 'src', 'index.ts')))) issues.push(issue('no-source-entry', 'error', 'src/index.ts 缺失'))
    if (!(await exists(path.join(dir, 'tsconfig.json')))) issues.push(issue('no-tsconfig', 'error', 'tsconfig.json 缺失'))
  }
  const scripts = pkg.scripts ?? {}
  const isJsEntry = typeof pkg.main === 'string' && /\.(?:js|mjs|cjs)$/.test(pkg.main)
  const hasBuild = typeof scripts.build === 'string' || typeof scripts.prepare === 'string'
  const hasPrepack = typeof scripts.prepack === 'string'
  if (!isJsEntry && (!hasBuild || !hasPrepack)) {
    if (typeof pkg.main === 'string' && !(await exists(path.join(dir, pkg.main))) && !hasBuild) issues.push(issue('no-build-entry', 'error', '入口不存在且无 build/prepare 脚本'))
    else {
      if (!hasBuild) issues.push(issue('no-build-script', 'warning', '缺 scripts.build 或 scripts.prepare'))
      if (!hasPrepack) issues.push(issue('no-build-script', 'warning', '缺 scripts.prepack'))
    }
  }
  return { patchFiles }
}

async function checkPatch(dir, pkg, kind, patchFiles, issues) {
  if (patchFiles.length === 0) return
  const seen = new Set()
  for (const file of patchFiles) {
    const read = await readTextCapped(path.join(dir, file), MAX_CONFIG_BYTES)
    if (read.kind !== 'ok') { issues.push(issue('no-patch', 'error', `patch 不可读: ${file}`)); continue }
    const sections = parsePatchText(read.text)
    const inserts = sections.filter(section => section.op === 'insert')
    if (inserts.length === 0) { issues.push(issue('malformed-patch', 'error', `${file}: 没有 insert section`)); continue }
    for (const section of sections) {
      for (const error of section.errors) issues.push(issue('malformed-patch', 'error', `${file}: ${error}`))
      for (const row of section.entries) {
        if (row.id === '') continue
        if (seen.has(row.id)) issues.push(issue('duplicate-row-id', 'error', `重复 row id: ${row.id}`))
        seen.add(row.id)
        if (CORE_ROWS.has(row.id)) issues.push(issue('core-row-id', 'error', `条目 id "${row.id}" 与官方核心 row 冲突`))
        if (kind === 'tool-bundle' && row.name !== '' && typeof pkg?.name === 'string' && row.name !== pkg.name) issues.push(issue('patch-name-mismatch', 'error', `patch name "${row.name}" 与 package name "${pkg.name}" 不一致`))
      }
    }
  }
}

function hasTsImport(text) {
  return /(?:(?:from|import)\s+|import\s*\(|require\s*\()['"](?:\.\.?\/)[^'"]+\.(?:ts|tsx|mts|cts)['"]/.test(text)
}

async function checkBuild(dir, pkg, kind, issues) {
  const main = typeof pkg?.main === 'string' ? pkg.main : undefined
  if (main !== undefined) {
    const read = await readTextCapped(path.join(dir, main), MAX_CONFIG_BYTES)
    if (read.kind === 'ok' && hasTsImport(read.text)) issues.push(issue('stale-ts-imports', 'error', `${main} 残留 .ts 相对导入`))
  }
  if (kind !== 'tool-bundle') return
  const tsconfig = await readJsonc(path.join(dir, 'tsconfig.json'))
  if (tsconfig === null) { issues.push(issue('no-tsconfig', 'error', 'tsconfig.json 缺失或非法 JSON')); return }
  const opts = tsconfig.compilerOptions ?? {}
  const { files } = await walkFiles(path.join(dir, 'src'), { maxDepth: 2, maxFiles: 300, accept: f => f.endsWith('.ts') })
  let usesTs = false
  for (const file of files) {
    const read = await readTextCapped(file.path, MAX_CONFIG_BYTES)
    if (read.kind === 'ok' && hasTsImport(read.text)) { usesTs = true; break }
  }
  if (usesTs && opts.allowImportingTsExtensions !== true) issues.push(issue('missing-ts-ext-imports', 'error', '使用了 .ts 相对导入但 tsconfig 缺 allowImportingTsExtensions'))
  if (usesTs && opts.allowImportingTsExtensions === true && opts.rewriteRelativeImportExtensions !== true) issues.push(issue('missing-rewrite-imports', 'error', '缺 rewriteRelativeImportExtensions，产物会残留 .ts 导入'))
  if (files.length === 0) issues.push(issue('no-source-entry', 'error', 'src 下没有 TypeScript 源文件'))
  const scripts = pkg?.scripts ?? {}
  if (typeof (scripts.build ?? scripts.prepare) !== 'string') issues.push(issue('no-build-script', 'warning', '缺 scripts.build 或 scripts.prepare'))
  if (typeof scripts.prepack !== 'string') issues.push(issue('no-build-script', 'warning', '缺 scripts.prepack'))
}

async function checkRegistry(dir, issues) {
  const read = await readJson(path.join(dir, 'dsh.plugin.json'))
  if (!read.ok) { issues.push(issue('malformed-registry-manifest', 'error', 'dsh.plugin.json 缺失或非法 JSON')); return }
  const manifest = read.value
  if (typeof manifest.id !== 'string' || !/^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)?$/.test(manifest.id)) issues.push(issue('invalid-registry-id', 'error', `非法 registry id: ${String(manifest.id)}`))
  if (typeof manifest.main !== 'string') issues.push(issue('registry-main-missing', 'error', 'registry main 未声明'))
  else try { await resolveContained(dir, manifest.main) } catch { issues.push(issue('registry-main-missing', 'error', `registry main 无效: ${manifest.main}`)) }
  if (manifest.engines?.dsh !== undefined && typeof manifest.engines.dsh !== 'string') issues.push(issue('invalid-engines-dsh', 'error', 'engines.dsh 必须是 string'))
}

async function checkSkill(dir, issues) {
  const candidates = [path.join(dir, 'SKILL.md')]
  const nested = await readdir(path.join(dir, 'skills')).catch(() => [])
  for (const name of nested) candidates.push(path.join(dir, 'skills', name, 'SKILL.md'))
  let found = false
  for (const file of candidates) {
    if (!(await exists(file))) continue
    found = true
    const read = await readTextCapped(file, MAX_README_BYTES)
    if (read.kind !== 'ok') continue
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read.text)
    if (match === null || !/^name:\s*\S+/m.test(match[1]) || !/^description:\s*\S+/m.test(match[1])) issues.push(issue('malformed-skill', 'warning', `${path.relative(dir, file)} frontmatter 缺 name/description`))
  }
  if (!found) issues.push(issue('malformed-skill', 'warning', 'SKILL.md 缺失'))
}

async function checkCollection(dir, issues) {
  const read = await readJson(path.join(dir, 'catalog.json'))
  if (!read.ok || typeof read.value.collection !== 'string' || !Array.isArray(read.value.plugins)) issues.push(issue('malformed-collection', 'warning', 'catalog.json 缺失或结构非法'))
}

async function checkDocs(dir, kind, issues) {
  const read = await readTextCapped(path.join(dir, 'README.md'), MAX_README_BYTES)
  const text = read.kind === 'ok' ? read.text : ''
  if (text === '' || !/dsh\s+plugin\s+--profile\s+\S+\s+add\b/.test(text)) issues.push(issue('missing-profile-install-example', 'warning', 'README 缺 `dsh plugin --profile <p> add <plugin>` 示例'))
  if (text.length > 0 && /(git\s+apply|patch\s+-p\d|cp\s+-r|rsync).{0,120}(dsh\/source|cordis\.yml|packages\/|apps\/)/i.test(text)) issues.push(issue('core-modification-required', 'warning', 'README 默认流程要求修改 DSH 核心'))
  void kind
}

function buildRepoReport(repo, dir, kind, issues, strict) {
  const errors = issues.filter(item => item.severity === 'error' || (strict && item.severity === 'warning'))
  const warnings = issues.filter(item => item.severity === 'warning' && !strict)
  const skipped = issues.filter(item => item.code === 'scan-truncated').map(item => item.detail)
  const applicable = PLUGIN_CHECK_RULES.filter(rule => rule.appliesTo.includes(kind))
  const byCode = new Map()
  for (const item of issues) {
    const list = byCode.get(item.code) ?? []
    list.push(item)
    byCode.set(item.code, list)
  }
  const checks = applicable.map(rule => {
    const hits = byCode.get(rule.code)
    if (hits === undefined) return { code: rule.code, status: 'pass' }
    if (rule.code === 'scan-truncated') return { code: rule.code, status: 'skipped' }
    return { code: rule.code, status: hits.some(hit => hit.severity === 'error' || strict) ? 'fail' : 'warn' }
  })
  return {
    repo, path: dir, kind,
    verdict: errors.length > 0 ? 'fail' : warnings.length > 0 ? 'warn' : 'pass',
    errors, warnings, skipped,
    checks: {
      total: checks.length,
      passed: checks.filter(item => item.status === 'pass').length,
      failed: checks.filter(item => item.status === 'fail').length,
      warned: checks.filter(item => item.status === 'warn').length,
      skipped: checks.filter(item => item.status === 'skipped').length,
    },
    suggestions: [...new Set(issues.map(item => suggestionFor(item.code, item.detail)))],
  }
}

export async function checkRepo(dir, options = {}) {
  throwIfAborted(options.signal)
  const runtimeVersion = options.runtimeVersion ?? '0.2.1-rc.5'
  const strict = options.strict === true
  const pkgRead = await readJson(path.join(dir, 'package.json'))
  const pkg = pkgRead.ok ? pkgRead.value : null
  const kind = await detectKind(dir, pkg)
  const issues = []
  if (kind === 'registry') await checkRegistry(dir, issues)
  else if (kind === 'skill') await checkSkill(dir, issues)
  else if (kind === 'collection') { await checkCollection(dir, issues); await checkDocs(dir, kind, issues) }
  else if (kind === 'bundle' || kind === 'tool-bundle') {
    const { patchFiles } = await checkManifest(dir, pkg, kind, runtimeVersion, issues)
    await checkPatch(dir, pkg, kind, patchFiles, issues)
    await checkBuild(dir, pkg, kind, issues)
    await checkDocs(dir, kind, issues)
  } else issues.push(issue('unsupported-kind', 'warning', `仓库形态为 ${kind}，已跳过详细检查`))
  return buildRepoReport(path.basename(dir), dir, kind, issues, strict)
}

export async function scanRepos(parent, options = {}) {
  const entries = await readdir(parent).catch(() => null)
  if (entries === null) throw new Error(`plugin_check: cannot read directory: ${parent}`)
  const dirs = entries.filter(name => name.startsWith('dsh-') || name.startsWith('@')).sort()
  const reports = []
  let truncated = false
  for (const name of dirs) {
    throwIfAborted(options.signal)
    if (reports.length >= MAX_REPOS) { truncated = true; break }
    const full = path.join(parent, name)
    const info = await lstatSafe(full)
    if (info === null || !info.isDirectory() || info.isSymbolicLink()) continue
    const hasMarker = await exists(path.join(full, 'package.json')) || await exists(path.join(full, 'SKILL.md')) || await exists(path.join(full, 'dsh.plugin.json'))
    if (!hasMarker) continue
    reports.push(await checkRepo(full, options))
  }
  return { root: parent, scanned: reports.length, reports, truncated }
}

export async function runPluginCheck(args, options = {}) {
  const action = String(args.action ?? '')
  const strict = args.strict === true
  const roots = options.roots ?? [process.cwd()]
  const target = typeof args.path === 'string' && args.path !== '' ? args.path : roots[0]
  if (action === 'schema') return { tool: 'plugin_check', version: 1, checks: PLUGIN_CHECK_RULES.map(({ code, severity, description, appliesTo }) => ({ code, severity, description, appliesTo })) }
  if (!path.isAbsolute(target)) throw new Error('plugin_check: path must be absolute')
  if (!roots.some(root => isWithinPath(root, target))) throw new Error('plugin_check: path is outside pluginCheckRoots')
  if (action === 'check') return checkRepo(target, { runtimeVersion: options.runtimeVersion, strict, signal: options.signal })
  if (action === 'scan') return scanRepos(target, { runtimeVersion: options.runtimeVersion, strict, signal: options.signal })
  throw new Error(`plugin_check: unknown action "${action}"`)
}

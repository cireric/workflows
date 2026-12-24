#!/usr/bin/env node
/**
 * One-click Mnemon Pack export (official format).
 *
 * Reuses the installed dsh-mnemon `MnemonPackManager` code, so the ZIP is the
 * same `mnemonpack` format the Web UI exports: manifest.json + checksums.json
 * + payload/{runtime,documents,data}. It does not need the Web UI/auth token.
 *
 * Usage:
 *   node scripts/mnemon-pack-export.mjs
 *   node scripts/mnemon-pack-export.mjs --out ~/.mnemon/backup/custom.zip
 *   node scripts/mnemon-pack-export.mjs --keep 30
 *   node scripts/mnemon-pack-export.mjs --scope global
 *   node scripts/mnemon-pack-export.mjs --package ~/.dsh/profiles/web/node_modules/dsh-mnemon
 *
 * Read-only on Mnemon data. Writes only the output ZIP plus short-lived temp
 * modules inside the package `lib/` dir (removed in `finally`).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const VALID_SCOPES = new Set(['global', 'workspace', 'workspaces', 'custom'])
const WEBUI_FALLBACK_HINT = 'Fallback: export via Web UI (设置 → 记忆系统 → 备份与迁移 → 导出 ZIP).'

function fail(message) {
  console.error(`${message}\n${WEBUI_FALLBACK_HINT}`)
  process.exit(1)
}

function option(name, fallback) {
  const index = process.argv.indexOf(name)
  return index === -1 ? fallback : process.argv[index + 1]
}

function expandHome(value) {
  return value === '~' ? homedir() : value.startsWith('~/') ? join(homedir(), value.slice(2)) : value
}

function resolveLockExportAlias(source) {
  const exportBlocks = source.matchAll(/export\s*\{([^}]+)\}/gu)
  for (const block of exportBlocks) {
    for (const part of block[1].split(',')) {
      const trimmed = part.trim()
      const aliased = trimmed.match(/^withMemoryStorageLock\s+as\s+([A-Za-z0-9_$]+)$/u)
      if (aliased) return aliased[1]
      if (trimmed === 'withMemoryStorageLock') return 'withMemoryStorageLock'
    }
  }
  return undefined
}

const packageDir = resolve(expandHome(option('--package', join(homedir(), '.dsh/profiles/web/node_modules/dsh-mnemon'))))
const libDir = join(packageDir, 'lib')
const indexPath = join(libDir, 'index.js')
if (!existsSync(indexPath)) {
  fail(`dsh-mnemon package not found: ${packageDir}`)
}

const scope = option('--scope', 'global')
if (!VALID_SCOPES.has(scope)) {
  fail(`--scope must be one of: ${[...VALID_SCOPES].join(', ')}`)
}

const root = resolve(expandHome(option('--root', join(homedir(), '.mnemon'))))
const stamp = new Date().toISOString().replace(/[:.]/gu, '-').replace('T', '_').replace('Z', '')
const out = resolve(expandHome(option('--out', join(homedir(), '.mnemon/backup', `mnemon-backup-${stamp}.zip`))))
const memoryLimit = Number(option('--memory-limit', '10240'))
const userLimit = Number(option('--user-limit', '4096'))
if (!Number.isSafeInteger(memoryLimit) || !Number.isSafeInteger(userLimit) || memoryLimit < 1 || userLimit < 1) {
  fail('memory/user limits must be positive integers')
}
const keep = Number(option('--keep', '0'))
if (!Number.isSafeInteger(keep) || keep < 0) {
  fail('--keep must be a non-negative integer')
}

const chunkFiles = readdirSync(libDir).filter(name => name.startsWith('strategy-configuration-') && name.endsWith('.js'))
let lockChunk
let lockAlias
for (const file of chunkFiles) {
  const alias = resolveLockExportAlias(readFileSync(join(libDir, file), 'utf8'))
  if (alias !== undefined) {
    lockChunk = file
    lockAlias = alias
    break
  }
}
if (lockChunk === undefined || lockAlias === undefined) {
  fail('withMemoryStorageLock export not found in dsh-mnemon/lib/strategy-configuration-*.js')
}

const id = `${process.pid}-${Date.now()}`
const modulePath = join(libDir, `pack-export.${id}.local.mjs`)
const runnerPath = join(libDir, `pack-export.${id}.run.mjs`)
const moduleName = `./${modulePath.slice(libDir.length + 1)}`

try {
  const indexSource = readFileSync(indexPath, 'utf8')
  if (!indexSource.includes('MnemonPackManager')) {
    fail('MnemonPackManager not found in dsh-mnemon/lib/index.js')
  }
  writeFileSync(modulePath, `${indexSource}\nexport { MnemonPackManager };\n`, { mode: 0o600 })
  writeFileSync(runnerPath, `
import { writeFileSync, mkdirSync, chmodSync } from 'node:fs'
import { dirname } from 'node:path'
import { MnemonPackManager } from '${moduleName}'
import { ${lockAlias} as withMemoryStorageLock } from './${lockChunk}'

export async function exportPack(out, root, scope, memoryLimit, userLimit) {
  const runner = {
    effectiveDataDir: () => root,
    withExclusive: operation => withMemoryStorageLock(root, operation),
  }
  const manager = new MnemonPackManager(runner, {
    storageScope: scope,
    runtimeMemory: { memoryLimitBytes: memoryLimit, userLimitBytes: userLimit },
  })
  const result = await manager.exportPack('full')
  mkdirSync(dirname(out), { recursive: true, mode: 0o700 })
  writeFileSync(out, Buffer.from(result.base64, 'base64'), { mode: 0o600 })
  chmodSync(out, 0o600)
  return {
    fileName: result.fileName,
    bytes: result.bytes,
    targetRoot: result.targetRoot,
    manifest: result.manifest,
  }
}
`, { mode: 0o600 })

  const { exportPack } = await import(`${pathToFileURL(runnerPath).href}?v=${Date.now()}`)
  const result = await exportPack(out, root, scope, memoryLimit, userLimit)
  const actualBytes = statSync(out).size
  const sha256 = createHash('sha256').update(readFileSync(out)).digest('hex')
  if (actualBytes !== result.bytes) throw new Error(`written size ${actualBytes} != manifest size ${result.bytes}`)
  console.log(JSON.stringify({
    out,
    bytes: actualBytes,
    sha256,
    fileName: result.fileName,
    targetRoot: result.targetRoot,
    summary: result.manifest.summary,
    exportedAt: result.manifest.exportedAt,
    pluginVersion: result.manifest.source.pluginVersion,
  }, null, 2))
  if (keep > 0) {
    const directory = resolve(out, '..')
    const backups = readdirSync(directory)
      .filter(name => /^mnemon-backup-.*\.zip$/u.test(name))
      .map(name => ({ name, mtime: statSync(join(directory, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)
    let pruned = 0
    for (const backup of backups.slice(keep)) {
      rmSync(join(directory, backup.name), { force: true })
      pruned += 1
    }
    if (pruned > 0) console.error(`pruned ${pruned} older backup(s) in ${directory}`)
  }
} catch (error) {
  fail(`Pack export failed: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  rmSync(modulePath, { force: true })
  rmSync(runnerPath, { force: true })
}

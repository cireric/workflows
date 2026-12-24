#!/usr/bin/env node
/**
 * Controlled, lock-safe batch deletion for Mnemon managed Documents.
 *
 * Reuses the installed `dsh-mnemon-source-documents` `DocumentController`, so
 * deletion runs under `.index.lock`, verifies `expectedRevision` and
 * `fileRevision`, rolls back file bytes if updating `index.json` fails, and
 * stays cache-coherent with a running DSH server (`statSync` diskIdentity).
 *
 * Default mode is `--dry-run`. Actual deletion requires explicit `--confirm`
 * and `--backup <pack.zip>`.
 *
 * Usage:
 *   node scripts/mnemon-doc-delete.mjs --id <uuid> [--id <uuid>]
 *   node scripts/mnemon-doc-delete.mjs --ids-file ids.txt
 *   node scripts/mnemon-doc-delete.mjs --ids-file ids.txt --backup ~/.mnemon/backup/mnemon-backup-*.zip --confirm
 *   node scripts/mnemon-doc-delete.mjs --ids-file ids.txt --allow-active --backup <zip> --confirm
 */
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const DOCUMENTS_ACTIVE_LIMIT_BYTES = 10485760

function fail(message) {
  console.error(message)
  process.exit(1)
}

function expandHome(value) {
  return value === '~' ? homedir() : value.startsWith('~/') ? join(homedir(), value.slice(2)) : value
}

function option(name, fallback) {
  const index = process.argv.indexOf(name)
  return index === -1 ? fallback : process.argv[index + 1]
}

function options(name) {
  const values = []
  for (let i = 0; i < process.argv.length; i += 1) {
    if (process.argv[i] === name && i + 1 < process.argv.length) {
      values.push(process.argv[i + 1])
    }
  }
  return values
}

function hasFlag(name) {
  return process.argv.includes(name)
}

function readIdsFile(filePath) {
  const raw = readFileSync(resolve(expandHome(filePath)), 'utf8')
  return raw
    .split(/\r?\n/u)
    .map(line => line.replace(/#.*$/u, '').trim())
    .filter(Boolean)
}

function collectIds() {
  const collected = [...options('--id')]
  const idsFile = option('--ids-file', undefined)
  if (idsFile !== undefined) {
    if (!existsSync(resolve(expandHome(idsFile)))) {
      fail(`--ids-file not found: ${idsFile}`)
    }
    collected.push(...readIdsFile(idsFile))
  }
  return [...new Set(collected.map(id => id.trim()).filter(Boolean))]
}

function countMarkdownFiles(directory) {
  if (!existsSync(directory)) return 0
  return readdirSync(directory).filter(name => name.endsWith('.md')).length
}

function findInboundActiveReferences(activeDir, targetEntries, targetIdSet) {
  const findings = []
  if (!existsSync(activeDir)) return findings
  const files = readdirSync(activeDir).filter(name => name.endsWith('.md'))
  const targetFiles = new Set(targetEntries.filter(entry => entry.status === 'active').map(entry => entry.filename))
  for (const file of files) {
    if (targetFiles.has(file)) continue
    const content = readFileSync(join(activeDir, file), 'utf8')
    for (const target of targetEntries) {
      const prefix = target.id.slice(0, 8)
      if (content.includes(target.id) || (prefix.length === 8 && content.includes(prefix))) {
        findings.push({
          activeFile: file,
          referencedId: target.id,
          referencedStatus: target.status,
          match: content.includes(target.id) ? 'full-id' : 'prefix-8',
        })
      }
    }
  }
  return findings.filter(item => !targetIdSet.has(item.activeFile))
}

function readIndex(indexPath) {
  const parsed = JSON.parse(readFileSync(indexPath, 'utf8'))
  if (parsed?.version !== 1 || !Array.isArray(parsed.documents)) {
    throw new Error(`Invalid documents index: ${indexPath}`)
  }
  return parsed
}

const root = resolve(expandHome(option('--root', join(homedir(), '.mnemon'))))
const workspace = resolve(expandHome(option('--workspace', process.cwd())))
const packageDir = resolve(expandHome(option('--package', join(homedir(), '.dsh/profiles/web/node_modules/dsh-mnemon-source-documents'))))
const backupArg = option('--backup', undefined)
const confirm = hasFlag('--confirm')
const allowActive = hasFlag('--allow-active')
const maxBatch = Number(option('--max-batch', '20'))

if (!Number.isSafeInteger(maxBatch) || maxBatch < 1) {
  fail('--max-batch must be a positive integer')
}

const ids = collectIds()
if (ids.length === 0) {
  fail('At least one exact document id is required via --id or --ids-file')
}
if (ids.length > maxBatch) {
  fail(`Refusing batch of ${ids.length} documents: exceeds --max-batch ${maxBatch}`)
}

if (confirm) {
  if (backupArg === undefined) {
    fail('--confirm requires --backup <pack.zip> (T8 gate)')
  }
  const backupPath = resolve(expandHome(backupArg))
  if (!existsSync(backupPath) || statSync(backupPath).size <= 0) {
    fail(`--backup file does not exist or is empty: ${backupPath}`)
  }
}

const documentsDir = join(root, 'documents')
const indexPath = join(documentsDir, 'index.json')
const activeDir = join(documentsDir, 'active')
const archivedDir = join(documentsDir, 'archived')

if (!existsSync(indexPath)) {
  fail(`Documents index not found: ${indexPath}`)
}

const libDir = join(packageDir, 'lib')
const libIndexPath = join(libDir, 'index.js')
if (!existsSync(libIndexPath)) {
  fail(`dsh-mnemon-source-documents package not found: ${packageDir}`)
}

const indexBefore = readIndex(indexPath)
const byId = new Map(indexBefore.documents.map(doc => [doc.id, doc]))
const missing = ids.filter(id => !byId.has(id))
if (missing.length > 0) {
  fail(`Target document id(s) not found in index.json (exact id required): ${missing.join(', ')}`)
}

const targets = ids.map(id => byId.get(id))
const activeTargets = targets.filter(doc => doc.status === 'active')
if (activeTargets.length > 0 && !allowActive) {
  fail(`Refusing to delete active document(s) without --allow-active: ${activeTargets.map(doc => doc.id).join(', ')}`)
}

const inboundActiveReferences = findInboundActiveReferences(activeDir, targets, new Set(ids))
const tempId = `${process.pid}-${Date.now()}`
const modulePath = join(libDir, `doc-delete.${tempId}.local.mjs`)
const runnerPath = join(libDir, `doc-delete.${tempId}.run.mjs`)
const moduleName = `./${modulePath.slice(libDir.length + 1)}`

try {
  const source = readFileSync(libIndexPath, 'utf8')
  if (!source.includes('DocumentController')) {
    fail('DocumentController not found in dsh-mnemon-source-documents/lib/index.js')
  }
  writeFileSync(modulePath, `${source}\nexport { DocumentController };\n`, { mode: 0o600 })
  writeFileSync(runnerPath, `
import { DocumentController } from '${moduleName}'

export function createController(workspace, root, limitBytes) {
  return new DocumentController(workspace, limitBytes, () => new Date(), root)
}
`, { mode: 0o600 })

  const { createController } = await import(`${pathToFileURL(runnerPath).href}?v=${Date.now()}`)
  const controller = createController(workspace, root, DOCUMENTS_ACTIVE_LIMIT_BYTES)

  const previewTargets = targets.map(doc => {
    const view = controller.get(doc.id)
    return {
      id: doc.id,
      title: doc.title,
      status: doc.status,
      filename: doc.filename,
      sizeBytes: doc.sizeBytes,
      revision: doc.revision,
      fileRevision: view.fileRevision,
    }
  })

  if (!confirm) {
    console.log(JSON.stringify({
      mode: 'dry-run',
      root,
      totalBefore: {
        documents: indexBefore.documents.length,
        active: indexBefore.documents.filter(doc => doc.status === 'active').length,
        archived: indexBefore.documents.filter(doc => doc.status === 'archived').length,
      },
      targets: previewTargets,
      inboundActiveReferences,
    }, null, 2))
    process.exit(0)
  }

  const deleted = []
  for (const target of previewTargets) {
    const expectedRevision = controller.revision()
    const current = controller.get(target.id)
    const result = await controller.deleteDocument(target.id, expectedRevision, current.fileRevision)
    deleted.push({
      id: target.id,
      status: target.status,
      filename: target.filename,
      action: result.action,
      fileRevision: current.fileRevision,
    })
  }

  const indexAfter = readIndex(indexPath)
  const indexActive = indexAfter.documents.filter(doc => doc.status === 'active').length
  const indexArchived = indexAfter.documents.filter(doc => doc.status === 'archived').length
  const diskActive = countMarkdownFiles(activeDir)
  const diskArchived = countMarkdownFiles(archivedDir)
  const remainingTargets = ids.filter(id => indexAfter.documents.some(doc => doc.id === id))

  const verification = {
    indexActive,
    diskActive,
    indexArchived,
    diskArchived,
    remainingTargets,
    ok: indexActive === diskActive && indexArchived === diskArchived && remainingTargets.length === 0,
  }

  console.log(JSON.stringify({
    mode: 'confirm',
    root,
    backup: resolve(expandHome(backupArg)),
    deletedCount: deleted.length,
    deletedIds: deleted.map(item => item.id),
    deleted,
    inboundActiveReferences,
    verification,
  }, null, 2))

  if (!verification.ok) {
    process.exit(1)
  }
} catch (error) {
  fail(`Document deletion failed: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  rmSync(modulePath, { force: true })
  rmSync(runnerPath, { force: true })
}

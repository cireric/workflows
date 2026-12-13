import type { Dirent } from 'node:fs'
import { open, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseDocument } from 'yaml'
import { isHttpUrl, normalizeUrl } from '../url.ts'

export type ExistingIndex = Map<string, string>

async function readSource(path: string, buffer: Buffer): Promise<string | undefined> {
  const file = await open(path, 'r')
  try {
    // Grow only for unusually large headers; never treat a chunk boundary as EOF.
    let data = buffer
    let used = 0
    let header: string
    while (true) {
      const { bytesRead } = await file.read(data, used, data.length - used)
      used += bytesRead
      const head = data.toString('utf8', 0, used)
      if (!/^\ufeff?---[ \t]*\r?\n/.test(head)) return undefined
      const end = /\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(head)
      if (end && (!bytesRead || end[0].endsWith('\n'))) {
        header = head.slice(0, end.index)
        break
      }
      if (!bytesRead) return undefined
      if (used === data.length) {
        if (used >= 256 * 1024) {
          console.warn('archive index: frontmatter exceeds 256 KiB or is unclosed')
          return undefined
        }
        const next = Buffer.alloc(used * 2)
        data.copy(next)
        data = next
      }
    }
    if (!header.includes('source_url')) return undefined
    const doc = parseDocument(header, { logLevel: 'silent' })
    if (doc.errors.length) return undefined
    const source = doc.get('source_url')
    return typeof source === 'string' && isHttpUrl(source) ? source : undefined
  } finally {
    await file.close()
  }
}

export async function buildExistingIndex(outputDir: string): Promise<ExistingIndex> {
  const index: ExistingIndex = new Map()
  let entries: Dirent[]
  try {
    entries = await readdir(outputDir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return index
    throw error
  }
  const buffer = Buffer.alloc(16 * 1024)
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue
    const path = join(outputDir, entry.name)
    try {
      const source = await readSource(path, buffer)
      if (!source) continue
      const key = normalizeUrl(source)
      if (!index.has(key)) index.set(key, path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return index
}

export async function findExisting(
  outputDir: string,
  sourceUrl: string,
): Promise<string | undefined> {
  const index = await buildExistingIndex(outputDir)
  return index.get(normalizeUrl(sourceUrl))
}

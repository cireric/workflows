import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** 固定字段顺序：archive.jsonl 是机器档案，字段顺序稳定才敢用 grep 粗查。 */
const FIELD_ORDER = [
  'id', 'title', 'url', 'url_key', 'hn_url', 'duplicate_of', 'author',
  'points', 'comments', 'created_at', 'first_seen', 'last_seen', 'observations',
  'score', 'signals', 'tag_status', 'tags', 'note',
]

function serialize(record) {
  const out = {}
  for (const key of FIELD_ORDER) {
    if (key in record) out[key] = record[key]
  }
  for (const key of Object.keys(record)) {
    if (!(key in out)) out[key] = record[key]
  }
  return JSON.stringify(out) // 默认紧凑，无空格
}

/**
 * @param {string} filePath
 * @returns {Promise<{ records: Map<string, object>, corruptLines: number }>}
 */
export async function readArchive(filePath) {
  let text
  try {
    text = await readFile(filePath, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') return { records: new Map(), corruptLines: 0 }
    throw err
  }

  const records = new Map()
  let corruptLines = 0
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.trim() === '') continue
    try {
      const record = JSON.parse(line)
      if (record && record.id !== undefined) records.set(String(record.id), record)
      else corruptLines += 1
    } catch {
      corruptLines += 1
    }
  }
  return { records, corruptLines }
}

/**
 * 原子写：先写同目录临时文件，再 rename 覆盖。
 * rename 在同一分区上是原子的，所以读方永远不会看到半截档案。
 *
 * @param {string} filePath
 * @param {Map<string, object>} records
 */
export async function writeArchiveAtomic(filePath, records) {
  await mkdir(dirname(filePath), { recursive: true })
  const tmpPath = join(dirname(filePath), '.' + 'archive.jsonl.tmp.' + process.pid)
  const body = [...records.values()].map(serialize).join('\n') + (records.size > 0 ? '\n' : '')
  try {
    await writeFile(tmpPath, body, 'utf8')
    await rename(tmpPath, filePath)
  } catch (err) {
    try { await unlink(tmpPath) } catch { /* 忽略清理失败 */ }
    throw err
  }
}

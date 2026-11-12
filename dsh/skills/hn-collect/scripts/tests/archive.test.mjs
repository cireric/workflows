import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readArchive, writeArchiveAtomic } from '../lib/archive.mjs'

async function tmp() {
  return await mkdtemp(join(tmpdir(), 'hn-archive-'))
}

test('文件不存在时返回空 Map', async () => {
  const dir = await tmp()
  const r = await readArchive(join(dir, 'nope.jsonl'))
  assert.equal(r.records.size, 0)
  assert.equal(r.corruptLines, 0)
  await rm(dir, { recursive: true, force: true })
})

test('损坏行被跳过并计数，其余正常读入', async () => {
  const dir = await tmp()
  const file = join(dir, 'archive.jsonl')
  await writeFile(file, [
    JSON.stringify({ id: '1', title: 'a' }),
    '{ this is not json',
    '',
    JSON.stringify({ id: '2', title: 'b' }),
  ].join('\n'), 'utf8')
  const r = await readArchive(file)
  assert.equal(r.records.size, 2)
  assert.equal(r.records.get('1').title, 'a')
  assert.ok(r.corruptLines >= 1)
  await rm(dir, { recursive: true, force: true })
})

test('原子写入后能读回，且不残留临时文件', async () => {
  const dir = await tmp()
  const file = join(dir, 'archive.jsonl')
  const records = new Map([
    ['1', { id: '1', title: 'x' }],
    ['2', { id: '2', title: 'y' }],
  ])
  await writeArchiveAtomic(file, records)
  const back = await readArchive(file)
  assert.equal(back.records.size, 2)
  const left = await readdir(dir)
  assert.deepEqual(left, ['archive.jsonl'])
  await rm(dir, { recursive: true, force: true })
})

test('写入使用紧凑序列化（无空格），便于 grep', async () => {
  const dir = await tmp()
  const file = join(dir, 'archive.jsonl')
  await writeArchiveAtomic(file, new Map([['1', { id: '1', tags: ['ai'] }]]))
  const text = await readFile(file, 'utf8')
  assert.ok(text.includes('"tags":["ai"]'))
  assert.ok(!text.includes('": '))
  await rm(dir, { recursive: true, force: true })
})

test('目标目录不存在时自动创建', async () => {
  const dir = await tmp()
  const file = join(dir, 'nested', 'deep', 'archive.jsonl')
  await writeArchiveAtomic(file, new Map([['1', { id: '1' }]]))
  const back = await readArchive(file)
  assert.equal(back.records.size, 1)
  await rm(dir, { recursive: true, force: true })
})

test('空 Map 写出空文件，读回为空', async () => {
  const dir = await tmp()
  const file = join(dir, 'archive.jsonl')
  await writeArchiveAtomic(file, new Map())
  const back = await readArchive(file)
  assert.equal(back.records.size, 0)
  await rm(dir, { recursive: true, force: true })
})

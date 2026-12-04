import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { planCuration, parseArgs, runCuration } from '../curate.mjs'

const NOW = '2026-10-24T00:00:00Z'
const NOW_MS = Date.parse(NOW)
const DAY = 86400000
const iso = (daysAgo) => new Date(NOW_MS - daysAgo * DAY).toISOString()

const rec = (id, ageDays, extra = {}) => ({
  id, title: 'T' + id, url: 'https://e.com/' + id, url_key: 'e.com/' + id,
  points: 100, comments: 5, first_seen: iso(ageDays), last_seen: iso(ageDays),
  observations: 1, score: 5, tags: [], note: '', ...extra,
})

async function archiveDir(items) {
  const dir = await mkdtemp(join(tmpdir(), 'hn-curate-'))
  await writeFile(join(dir, 'archive.jsonl'), items.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  return dir
}

test('planCuration 按 14 / 90 天分成热温冷三区', () => {
  const rows = [rec('1', 5), rec('2', 30), rec('3', 200)]
  const { tiers } = planCuration(rows, { nowMs: NOW_MS })
  assert.deepEqual(tiers.hot.map((r) => r.id), ['1'])
  assert.deepEqual(tiers.warm.map((r) => r.id), ['2'])
  assert.deepEqual(tiers.cold.map((r) => r.id), ['3'])
})

test('候选必须同时满足：超龄、只见过一次、note 为空', () => {
  const rows = [
    rec('live', 200),
    rec('noted', 200, { note: '重要' }),
    rec('seen', 200, { observations: 3 }),
    rec('fresh', 10),
  ]
  const { candidates } = planCuration(rows, { nowMs: NOW_MS })
  assert.deepEqual(candidates.map((r) => r.id), ['live'])
})

test('没有 first_seen 的记录既不进冷区也不算候选', () => {
  const rows = [{ id: 'x', title: 'no date', observations: 1, note: '' }]
  const { tiers, candidates } = planCuration(rows, { nowMs: NOW_MS })
  assert.equal(tiers.cold.length, 0)
  assert.equal(tiers.undated.length, 1)
  assert.deepEqual(candidates, [])
})

test('keepTagged 时带标签的一律保留', () => {
  const rows = [rec('tagged', 200, { tags: ['ai'] }), rec('bare', 200)]
  const { candidates } = planCuration(rows, { nowMs: NOW_MS, keepTagged: true })
  assert.deepEqual(candidates.map((r) => r.id), ['bare'])
  const all = planCuration(rows, { nowMs: NOW_MS })
  assert.equal(all.candidates.length, 2)
})

test('parseArgs 默认值与 --min-age-days 覆盖', () => {
  const d = parseArgs(['--out', 'x'])
  assert.equal(d.minAgeDays, 90)
  assert.equal(d.minObs, 1)
  assert.equal(d.apply, false)
  assert.equal(parseArgs(['--min-age-days', '30', '--apply']).minAgeDays, 30)
  assert.equal(parseArgs(['--min-age-days', '30', '--apply']).apply, true)
})

test('dry-run 不改动任何文件', async () => {
  const dir = await archiveDir([rec('keep', 5), rec('old', 200)])
  const before = await readFile(join(dir, 'archive.jsonl'), 'utf8')
  const r = await runCuration({ out: dir, now: NOW, stdout: () => {} })
  assert.equal(r.exitCode, 0)
  assert.equal(r.candidates.length, 1)
  assert.equal(await readFile(join(dir, 'archive.jsonl'), 'utf8'), before)
  assert.deepEqual((await readdir(dir)).sort(), ['archive.jsonl'])
})

test('--apply 把候选移到 archive-cold.jsonl 并留备份', async () => {
  const dir = await archiveDir([rec('keep', 5), rec('old', 200), rec('alsoOld', 150)])
  const r = await runCuration({ out: dir, now: NOW, apply: true, stdout: () => {} })
  assert.equal(r.exitCode, 0)
  const kept = (await readFile(join(dir, 'archive.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(kept.map((x) => x.id), ['keep'])
  const cold = (await readFile(join(dir, 'archive-cold.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(cold.map((x) => x.id).sort(), ['alsoOld', 'old'])
  const files = await readdir(dir)
  assert.ok(files.some((f) => f.startsWith('archive.jsonl.bak.')), '应留下备份')
  assert.ok(!files.some((f) => f.includes('.tmp.')), '不应留下临时文件')
})

test('--apply 默认自动重渲染，--no-render 可关闭', async () => {
  const dir = await archiveDir([rec('keep', 5), rec('old', 200)])
  await runCuration({ out: dir, now: NOW, apply: true, stdout: () => {} })
  assert.ok((await readdir(dir)).includes('index.html'), '--apply 后应自动生成 index.html')

  const dir2 = await archiveDir([rec('old2', 200)])
  await runCuration({ out: dir2, now: NOW, apply: true, render: false, stdout: () => {} })
  assert.ok(!(await readdir(dir2)).includes('index.html'), '--no-render 时不应生成页面')
  await rm(dir, { recursive: true, force: true })
  await rm(dir2, { recursive: true, force: true })
})

test('--keep-backups 只保留最近 N 个备份', async () => {
  const dir = await archiveDir([rec('keep', 5), rec('old', 200)])
  for (let i = 1; i <= 6; i++) {
    await writeFile(join(dir, 'archive.jsonl.bak.2026-01-0' + i + 'T00-00-00-000Z'), 'x', 'utf8')
  }
  await runCuration({ out: dir, now: NOW, apply: true, keepBackups: 3, render: false, stdout: () => {} })
  const backups = (await readdir(dir)).filter((f) => f.startsWith('archive.jsonl.bak.'))
  assert.equal(backups.length, 3)
  assert.ok(backups.includes('archive.jsonl.bak.2026-01-06T00-00-00-000Z'), '应保留最新的旧备份')
  assert.ok(!backups.includes('archive.jsonl.bak.2026-01-01T00-00-00-000Z'), '最旧的应被清理')
  await rm(dir, { recursive: true, force: true })
})

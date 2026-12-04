import test from 'node:test'
import assert from 'node:assert/strict'
import { selectNew } from '../lib/select.mjs'

const NOW = 1_800_000_000
const mk = (id, points, ageH, comments = 0) => ({
  objectID: id, points, num_comments: comments, created_at_i: NOW - ageH * 3600,
})
const opts = (over = {}) => ({
  candidates: [], existing: new Map(), top: 20, lateReserve: 0, nowMs: NOW * 1000, ...over,
})

test('早发新帖压过老的大帖（gravity 的函数形式）', () => {
  const candidates = [mk('old', 900, 40), mk('young', 150, 5)]
  const { picked } = selectNew(opts({ candidates, top: 1 }))
  assert.equal(picked[0].objectID, 'young')
})

test('late-reserve 保住迟到爆款', () => {
  const candidates = [mk('young1', 300, 6), mk('young2', 280, 7), mk('old', 800, 30)]
  const { picked } = selectNew(opts({ candidates, top: 2, lateReserve: 1 }))
  const ids = picked.map((p) => p.objectID)
  assert.ok(ids.includes('old'), '迟到爆款应在名额内')
  assert.ok(ids.includes('young1'))
  assert.equal(ids.length, 2)
})

test('已有条目不会被当成新增', () => {
  const candidates = [mk('a', 500, 10)]
  const { picked } = selectNew(opts({ candidates, existing: new Map([['a', { id: 'a' }]]), top: 20 }))
  assert.equal(picked.length, 0)
})

test('skipped 统计的是过线未入库的条数', () => {
  const candidates = [mk('a', 900, 5), mk('b', 800, 6), mk('c', 700, 7)]
  const { picked, skipped } = selectNew(opts({ candidates, top: 1 }))
  assert.equal(picked.length, 1)
  assert.equal(skipped, 2)
})

test('同一 id 不会被两条轨道重复选中', () => {
  const candidates = [mk('big', 900, 30), mk('mid', 500, 10)]
  const { picked } = selectNew(opts({ candidates, top: 2, lateReserve: 1 }))
  const ids = picked.map((p) => p.objectID)
  assert.deepEqual([...ids].sort(), ['big', 'mid'])
})

test('late-reserve 大于候选数时不超额', () => {
  const candidates = [mk('big', 900, 30)]
  const { picked } = selectNew(opts({ candidates, top: 20, lateReserve: 4 }))
  assert.equal(picked.length, 1)
})

test('结果按 score 降序，且每条带 computed 分数', () => {
  const candidates = [mk('a', 100, 3), mk('b', 500, 20), mk('c', 300, 8)]
  const { picked } = selectNew(opts({ candidates, top: 3 }))
  for (let i = 1; i < picked.length; i++) {
    assert.ok(picked[i - 1].__score >= picked[i].__score)
  }
})

test('空候选返回空数组且 skipped 为 0', () => {
  const { picked, skipped } = selectNew(opts({}))
  assert.deepEqual(picked, [])
  assert.equal(skipped, 0)
})

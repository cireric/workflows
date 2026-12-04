import test from 'node:test'
import assert from 'node:assert/strict'
import { scoreStory } from '../lib/score.mjs'

const NOW = Date.UTC(2026, 9, 22, 12, 0, 0) / 1000

test('gravity 按 (points-1)/(age+2)^1.8 计算', () => {
  const h = { objectID: '1', points: 101, num_comments: 10, created_at_i: NOW - 8 * 3600 }
  const s = scoreStory(h, NOW * 1000)
  assert.ok(Math.abs(s.gravity - (100 / 10 ** 1.8)) < 1e-9)
})

test('讨论项按每小时评论数计算', () => {
  const h = { objectID: '2', points: 50, num_comments: 40, created_at_i: NOW - 8 * 3600 }
  const s = scoreStory(h, NOW * 1000)
  assert.ok(Math.abs(s.discussion_rate - 5) < 1e-9)
  assert.ok(Math.abs(s.score - (s.gravity + 1.5)) < 1e-9)
})

test('未来时间戳被夹到 0.25h，不产生负年龄', () => {
  const h = { objectID: '3', points: 9, num_comments: 1, created_at_i: NOW + 5 * 3600 }
  const s = scoreStory(h, NOW * 1000)
  assert.ok(Number.isFinite(s.gravity) && s.gravity > 0)
  assert.equal(s.discussion_rate, 4)   // 1 评论 / 0.25h
})

test('points=0 不出现正 gravity', () => {
  const h = { objectID: '4', points: 0, num_comments: 0, created_at_i: NOW - 3600 }
  assert.ok(scoreStory(h, NOW * 1000).gravity <= 0)
})

test('分数可观：8 小时 900 分的帖 gravity 显著高于 3 小时 50 分', () => {
  const old = scoreStory({ points: 900, num_comments: 400, created_at_i: NOW - 40 * 3600 }, NOW * 1000)
  const young = scoreStory({ points: 150, num_comments: 20, created_at_i: NOW - 5 * 3600 }, NOW * 1000)
  assert.ok(young.gravity > old.gravity, '5h/150p 应压过 40h/900p')
})

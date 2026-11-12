import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeReview, VOCAB } from '../lib/review.mjs'

const records = () => new Map([
  ['1', { id: '1', tags: [], note: '', tag_status: 'pending' }],
  ['2', { id: '2', tags: [], note: '', tag_status: 'pending' }],
])

test('正常合并后变成 tagged', () => {
  const r = records()
  const out = mergeReview(r, { 1: { tags: ['ai', 'infra'], note: '模型与云' } })
  assert.deepEqual(r.get('1').tags, ['ai', 'infra'])
  assert.equal(r.get('1').tag_status, 'tagged')
  assert.equal(r.get('1').note, '模型与云')
  assert.equal(out.merged, 1)
})

test('未知 id 被忽略并报告', () => {
  const r = records()
  const out = mergeReview(r, { 999: { tags: ['ai'], note: 'x' } })
  assert.equal(r.size, 2)
  assert.deepEqual(out.unknownIds, ['999'])
})

test('非法标签被丢弃，合法标签保留', () => {
  const r = records()
  const out = mergeReview(r, { 1: { tags: ['ai', 'artificial-intelligence'], note: 'n' } })
  assert.deepEqual(r.get('1').tags, ['ai'])
  assert.deepEqual(out.rejectedTags, ['artificial-intelligence'])
})

test('只有 note 没有 tags 时保持 pending，note 保留', () => {
  const r = records()
  mergeReview(r, { 1: { tags: [], note: '只是备注' } })
  assert.equal(r.get('1').tag_status, 'pending')
  assert.equal(r.get('1').note, '只是备注')
})

test('全部标签非法时也不得标成 tagged', () => {
  const r = records()
  mergeReview(r, { 1: { tags: ['nope'], note: '' } })
  assert.equal(r.get('1').tag_status, 'pending')
  assert.deepEqual(r.get('1').tags, [])
})

test('标签去重', () => {
  const r = records()
  mergeReview(r, { 1: { tags: ['ai', 'ai'], note: '' } })
  assert.deepEqual(r.get('1').tags, ['ai'])
})

test('词表就是设计里的 12 个值', () => {
  assert.deepEqual([...VOCAB].sort(), [
    'ai', 'business', 'culture', 'hardware', 'infra', 'languages',
    'other', 'policy', 'privacy', 'science', 'security', 'web',
  ])
})

test('review 为空对象时不改动任何记录', () => {
  const r = records()
  const out = mergeReview(r, {})
  assert.equal(out.merged, 0)
  assert.equal(r.get('1').tag_status, 'pending')
})

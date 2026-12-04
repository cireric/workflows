import test from 'node:test'
import assert from 'node:assert/strict'
import { scoreJudgments } from '../trigger-eval.mjs'

const queries = [
  { id: 1, query: 'a', should_trigger: true },
  { id: 2, query: 'b', should_trigger: true },
  { id: 3, query: 'c', should_trigger: false },
  { id: 4, query: 'd', should_trigger: false },
]

test('scoreJudgments 计算准确率/精确率/召回率与误判列表', () => {
  const r = scoreJudgments(queries, { 1: true, 2: false, 3: true, 4: false })
  assert.equal(r.tp, 1)
  assert.equal(r.fn, 1)
  assert.equal(r.fp, 1)
  assert.equal(r.tn, 1)
  assert.equal(r.accuracy, 0.5)
  assert.equal(r.precision, 0.5)
  assert.equal(r.recall, 0.5)
  assert.deepEqual(r.falsePositives.map((q) => q.id), [3])
  assert.deepEqual(r.falseNegatives.map((q) => q.id), [2])
})

test('judgments 缺条目时报错，避免静默算错', () => {
  assert.throws(() => scoreJudgments(queries, [{ id: 1, triggered: true }]), /缺少 id=2/)
})

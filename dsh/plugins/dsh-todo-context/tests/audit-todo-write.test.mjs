import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import { LEGAL_CHAIN, REPLAY_INITIAL, REPLAY_SEQ1026, REPLAY_SEQ122, REPLAY_SEQ209 } from './replay-fixtures.mjs'

const todo = (content, status) => ({ content, status })
const codesOf = result => result.details.violations.map(violation => violation.code)

test('auditTodoWrite returns a deterministic closed verdict union with counts in details', () => {
  const prev = [todo('alpha', 'in_progress'), todo('beta', 'pending')]
  const next = [todo('alpha', 'completed'), todo('beta', 'in_progress')]
  const first = plugin.auditTodoWrite(prev, next)
  const second = plugin.auditTodoWrite(prev, next)

  assert.deepEqual(first, second)
  assert.equal(first.verdict, 'allow')
  assert.deepEqual(first.details, { newlyCompleted: 1, completedFromPending: 0, violations: [] })

  const noop = plugin.auditTodoWrite(prev, prev)
  assert.equal(noop.verdict, 'allow-noop')
  assert.deepEqual(noop.details, { newlyCompleted: 0, completedFromPending: 0, violations: [] })

  const denied = plugin.auditTodoWrite([todo('alpha', 'pending')], [todo('alpha', 'completed')])
  assert.equal(denied.verdict, 'deny')
  assert.equal(typeof denied.code, 'string')
  assert.equal(typeof denied.details.newlyCompleted, 'number')
  assert.equal(typeof denied.details.completedFromPending, 'number')

  const snapshot = JSON.stringify([prev, next])
  plugin.auditTodoWrite(prev, next)
  assert.equal(JSON.stringify([prev, next]), snapshot)
})

test('H1 allows one newly completed item and denies two', () => {
  assert.equal(
    plugin.auditTodoWrite(
      [todo('alpha', 'in_progress'), todo('beta', 'pending')],
      [todo('alpha', 'completed'), todo('beta', 'in_progress')],
    ).verdict,
    'allow',
  )

  const result = plugin.auditTodoWrite(
    [todo('alpha', 'in_progress'), todo('beta', 'in_progress')],
    [todo('alpha', 'completed'), todo('beta', 'completed')],
  )
  assert.equal(result.verdict, 'deny')
  assert.equal(result.code, plugin.AUDIT_CODES.H1)
  const violation = result.details.violations.find(item => item.code === plugin.AUDIT_CODES.H1)
  assert.equal(violation.count, 2)
  assert.deepEqual(violation.contents, ['alpha', 'beta'])
  assert.equal(result.details.newlyCompleted, 2)
  assert.equal(result.details.completedFromPending, 0)
})

test('H2 allows completion from in_progress and denies pending-to-completed and new-to-completed', () => {
  assert.equal(plugin.auditTodoWrite([todo('alpha', 'in_progress')], [todo('alpha', 'completed')]).verdict, 'allow')

  const fromPending = plugin.auditTodoWrite([todo('alpha', 'pending')], [todo('alpha', 'completed')])
  assert.equal(fromPending.verdict, 'deny')
  assert.equal(fromPending.code, plugin.AUDIT_CODES.H2)
  assert.equal(fromPending.details.completedFromPending, 1)
  assert.deepEqual(fromPending.details.violations[0].contents, ['alpha'])

  const fromNew = plugin.auditTodoWrite([todo('beta', 'pending')], [todo('beta', 'pending'), todo('gamma', 'completed')])
  assert.equal(fromNew.verdict, 'deny')
  assert.equal(fromNew.code, plugin.AUDIT_CODES.H2)
})

test('H3 allows one in_progress and denies two', () => {
  assert.equal(
    plugin.auditTodoWrite([todo('alpha', 'pending'), todo('beta', 'pending')], [todo('alpha', 'in_progress'), todo('beta', 'pending')]).verdict,
    'allow',
  )

  const result = plugin.auditTodoWrite(
    [todo('alpha', 'in_progress'), todo('beta', 'pending')],
    [todo('alpha', 'in_progress'), todo('beta', 'in_progress')],
  )
  assert.equal(result.verdict, 'deny')
  assert.equal(result.code, plugin.AUDIT_CODES.H3)
  assert.deepEqual(result.details.violations[0].contents, ['alpha', 'beta'])
  assert.equal(result.details.violations[0].count, 2)
})

test('H4 keeps completed items immutable and allows an unchanged completed item', () => {
  assert.equal(
    plugin.auditTodoWrite([todo('alpha', 'completed'), todo('beta', 'pending')], [todo('alpha', 'completed'), todo('beta', 'in_progress')]).verdict,
    'allow',
  )

  const removed = plugin.auditTodoWrite([todo('alpha', 'completed'), todo('beta', 'pending')], [todo('beta', 'pending')])
  assert.equal(removed.verdict, 'deny')
  assert.equal(removed.code, plugin.AUDIT_CODES.H4)
  assert.deepEqual(removed.details.violations[0].contents, ['alpha'])

  const downgraded = plugin.auditTodoWrite([todo('alpha', 'completed')], [todo('alpha', 'pending')])
  assert.equal(downgraded.verdict, 'deny')
  assert.equal(downgraded.code, plugin.AUDIT_CODES.H4)

  const reworded = plugin.auditTodoWrite([todo('alpha', 'completed')], [todo('alpha renamed', 'pending')])
  assert.equal(reworded.verdict, 'deny')
  assert.equal(reworded.code, plugin.AUDIT_CODES.H4)
})

test('H5 denies completed items on a first write and allows a first write without them', () => {
  assert.equal(plugin.auditTodoWrite(null, [todo('alpha', 'in_progress'), todo('beta', 'pending')]).verdict, 'allow')
  assert.equal(plugin.auditTodoWrite([], [todo('alpha', 'pending')]).verdict, 'allow')

  const result = plugin.auditTodoWrite(null, [todo('alpha', 'completed')])
  assert.equal(result.verdict, 'deny')
  assert.equal(result.code, plugin.AUDIT_CODES.H5)
  assert.ok(codesOf(result).includes(plugin.AUDIT_CODES.H2))
  assert.deepEqual(result.details.violations.find(item => item.code === plugin.AUDIT_CODES.H5).contents, ['alpha'])
})

test('multiple violations report the fixed priority and list every violation', () => {
  assert.deepEqual(plugin.AUDIT_PRIORITY, [
    plugin.AUDIT_CODES.H5,
    plugin.AUDIT_CODES.H1,
    plugin.AUDIT_CODES.H2,
    plugin.AUDIT_CODES.H3,
    plugin.AUDIT_CODES.H4,
    plugin.AUDIT_CODES.STRUCTURE,
  ])

  const firstWriteBatch = plugin.auditTodoWrite(null, [todo('alpha', 'completed'), todo('beta', 'completed'), todo('gamma', 'completed')])
  assert.equal(firstWriteBatch.code, plugin.AUDIT_CODES.H5)
  assert.deepEqual(codesOf(firstWriteBatch), [plugin.AUDIT_CODES.H5, plugin.AUDIT_CODES.H1, plugin.AUDIT_CODES.H2])

  const structureBelowH4 = plugin.auditTodoWrite([todo('alpha', 'completed')], [{ content: 'beta', status: 'bogus' }])
  assert.equal(structureBelowH4.code, plugin.AUDIT_CODES.H4)
  assert.deepEqual(codesOf(structureBelowH4), [plugin.AUDIT_CODES.H4, plugin.AUDIT_CODES.STRUCTURE])
})

test('structural errors have their own code after the H rules', () => {
  const cases = [
    plugin.auditTodoWrite(null, 'not an array'),
    plugin.auditTodoWrite([todo('alpha', 'completed')], 'not an array'),
    plugin.auditTodoWrite([], [{ content: 'alpha', status: 'done' }]),
    plugin.auditTodoWrite([], [{ content: 42, status: 'pending' }]),
    plugin.auditTodoWrite([], [null]),
  ]
  for (const result of cases) {
    assert.equal(result.verdict, 'deny')
    assert.equal(result.code, plugin.AUDIT_CODES.STRUCTURE)
  }
  assert.equal(new Set(Object.values(plugin.AUDIT_CODES)).size, 6)
})

test('all legal transitions are allowed', () => {
  const cases = [
    ['pending to in_progress', [todo('alpha', 'pending')], [todo('alpha', 'in_progress')]],
    ['in_progress to completed', [todo('alpha', 'in_progress')], [todo('alpha', 'completed')]],
    ['complete current and activate next', [todo('alpha', 'in_progress'), todo('beta', 'pending')], [todo('alpha', 'completed'), todo('beta', 'in_progress')]],
    ['in_progress to pending', [todo('alpha', 'in_progress')], [todo('alpha', 'pending')]],
    ['add pending', [todo('alpha', 'pending')], [todo('alpha', 'pending'), todo('beta', 'pending')]],
    ['add in_progress when no active', [todo('alpha', 'pending')], [todo('alpha', 'pending'), todo('beta', 'in_progress')]],
    ['delete pending', [todo('alpha', 'pending')], []],
    ['delete in_progress', [todo('alpha', 'in_progress')], []],
    ['reword pending', [todo('alpha', 'pending')], [todo('alpha renamed', 'pending')]],
    ['reword in_progress', [todo('alpha', 'in_progress')], [todo('alpha renamed', 'in_progress')]],
    ['reorder', [todo('alpha', 'in_progress'), todo('beta', 'pending')], [todo('beta', 'pending'), todo('alpha', 'in_progress')]],
  ]
  for (const [name, prev, next] of cases) {
    assert.equal(plugin.auditTodoWrite(prev, next).verdict, 'allow', name)
  }
})

test('no-op write is allow-noop and reorder is not a no-op', () => {
  const list = [todo('alpha', 'in_progress'), todo('beta', 'pending')]
  assert.equal(plugin.auditTodoWrite(list, list.map(item => ({ ...item }))).verdict, 'allow-noop')
  assert.equal(plugin.auditTodoWrite(list, [todo('beta', 'pending'), todo('alpha', 'in_progress')]).verdict, 'allow')
  assert.equal(plugin.auditTodoWrite(null, []).verdict, 'allow-noop')
  assert.equal(plugin.auditTodoWrite([todo('alpha', 'pending')], [todo(' alpha ', 'pending')]).verdict, 'allow-noop')
})

test('3-8 item count is guidance only and never denies', () => {
  const nine = Array.from({ length: 9 }, (_, index) => todo(`task ${index}`, 'pending'))
  assert.equal(plugin.auditTodoWrite(null, nine).verdict, 'allow')
  assert.equal(plugin.auditTodoWrite(null, [todo('solo', 'in_progress')]).verdict, 'allow')
})

test('session replay fixtures yield the recorded verdicts', () => {
  assert.equal(plugin.auditTodoWrite(null, REPLAY_INITIAL).verdict, 'allow')

  const seq122 = plugin.auditTodoWrite(REPLAY_INITIAL, REPLAY_SEQ122)
  assert.equal(seq122.verdict, 'deny')
  assert.equal(seq122.code, plugin.AUDIT_CODES.H3)
  assert.deepEqual(codesOf(seq122), [plugin.AUDIT_CODES.H3])

  const seq209 = plugin.auditTodoWrite(REPLAY_SEQ122, REPLAY_SEQ209)
  assert.equal(seq209.verdict, 'deny')
  assert.equal(seq209.code, plugin.AUDIT_CODES.H1)
  assert.equal(seq209.details.newlyCompleted, 2)
  assert.deepEqual(codesOf(seq209), [plugin.AUDIT_CODES.H1, plugin.AUDIT_CODES.H3])

  const seq1026 = plugin.auditTodoWrite(REPLAY_SEQ209, REPLAY_SEQ1026)
  assert.equal(seq1026.verdict, 'deny')
  assert.equal(seq1026.code, plugin.AUDIT_CODES.H1)
  assert.equal(seq1026.details.newlyCompleted, 4)
  assert.equal(seq1026.details.completedFromPending, 2)
  assert.ok(codesOf(seq1026).includes(plugin.AUDIT_CODES.H2))

  let prev = null
  for (const next of LEGAL_CHAIN) {
    assert.equal(plugin.auditTodoWrite(prev, next).verdict, 'allow')
    prev = next
  }
})

test('audit codes never include a duplicate-content code', () => {
  assert.ok(Object.values(plugin.AUDIT_CODES).every(code => !code.includes('DUPLICATE')))
})

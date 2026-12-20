import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import { contextWith, mount, todo } from './session-state-ledger.host.mjs'
import {
  LEGAL_CHAIN,
  REPLAY_INITIAL,
  REPLAY_SEQ1026,
  REPLAY_SEQ122,
  REPLAY_SEQ209,
  TURN_1_ATTEMPTS,
  TURN_1_STEPS,
} from './replay-fixtures.mjs'

/** Independent H1-H5 checker written from the spec, not from auditTodoWrite. */
function invariantViolations(prev, next) {
  const before = Array.isArray(prev) ? prev : []
  const after = Array.isArray(next) ? next : []
  const prevStatus = new Map(before.map(item => [item.content.trim(), item.status]))
  const newlyCompleted = after.filter(
    item => item.status === 'completed' && prevStatus.get(item.content.trim()) !== 'completed',
  )
  const violations = []
  if (newlyCompleted.length > 1) violations.push('H1')
  if (newlyCompleted.some(item => prevStatus.get(item.content.trim()) !== 'in_progress')) violations.push('H2')
  if (after.filter(item => item.status === 'in_progress').length > 1) violations.push('H3')
  const kept = item => after.some(other => other.content.trim() === item.content.trim() && other.status === 'completed')
  if (before.some(item => item.status === 'completed' && !kept(item))) violations.push('H4')
  if (before.length === 0 && after.some(item => item.status === 'completed')) violations.push('H5')
  return violations
}

test('full turn-1 event history replay: invariants hold and denials leave no todo/write event', async () => {
  const h = await mount()
  const session = {}
  h.drive(session, { type: 'turn/start', data: { turn: 1 } })

  const attempts = []
  const accepted = []
  for (let step = 1; step <= TURN_1_STEPS; step++) {
    h.drive(session, { type: 'step/start', data: {} })
    const recorded = TURN_1_ATTEMPTS.find(entry => entry.step === step)
    if (recorded === undefined) continue

    const prev = h.stateOf(session).todos
    const stateBefore = JSON.stringify(h.stateOf(session))
    const logBefore = h.eventsOf(session).length
    const outcome = await h.attempt(session, recorded.todos)
    attempts.push({ prev, todos: recorded.todos, outcome })

    if (outcome.decision.kind === 'deny') {
      assert.equal(outcome.nextCalls, 0)
      assert.equal(JSON.stringify(h.stateOf(session)), stateBefore)
      assert.equal(h.eventsOf(session).length, logBefore)
    } else {
      assert.equal(outcome.nextCalls, 1)
      accepted.push({ prev, next: recorded.todos })
    }
  }

  assert.deepEqual(attempts.map(entry => entry.outcome.decision.kind), ['allow', 'deny', 'deny', 'deny'])
  assert.deepEqual(accepted.map(entry => entry.next), [REPLAY_INITIAL])

  for (const entry of accepted) assert.deepEqual(invariantViolations(entry.prev, entry.next), [])
  for (const entry of attempts) {
    assert.equal(entry.outcome.decision.kind === 'deny', invariantViolations(entry.prev, entry.todos).length > 0)
  }

  const writes = h.eventsOf(session).filter(event => event.type === 'todo/write')
  assert.equal(writes.length, accepted.length)
  assert.deepEqual(writes.map(event => event.data.todos), accepted.map(entry => entry.next))
  assert.equal(h.eventsOf(session).filter(event => event.type === 'step/start').length, TURN_1_STEPS)
  assert.equal(h.stateOf(session).writeSeq, 1)
  assert.equal(h.stateOf(session).stepsSinceWrite, TURN_1_STEPS - 2)
  assert.deepEqual(h.stateOf(session).todos, REPLAY_INITIAL)
})

test('the recorded session transitions replay to their recorded verdicts', () => {
  assert.equal(plugin.auditTodoWrite(null, REPLAY_INITIAL).verdict, 'allow')

  const seq122 = plugin.auditTodoWrite(REPLAY_INITIAL, REPLAY_SEQ122)
  assert.equal(seq122.verdict, 'deny')
  assert.equal(seq122.code, plugin.AUDIT_CODES.H3)

  const seq209 = plugin.auditTodoWrite(REPLAY_SEQ122, REPLAY_SEQ209)
  assert.equal(seq209.verdict, 'deny')
  assert.equal(seq209.code, plugin.AUDIT_CODES.H1)

  const seq1026 = plugin.auditTodoWrite(REPLAY_SEQ209, REPLAY_SEQ1026)
  assert.equal(seq1026.verdict, 'deny')
  assert.equal(seq1026.code, plugin.AUDIT_CODES.H1)
  assert.ok(seq1026.details.violations.some(violation => violation.code === plugin.AUDIT_CODES.H2))
})

test('the canonical legal chain is accepted through the gate and satisfies H1-H5 at every step', async () => {
  const h = await mount()
  const session = {}
  let prev = null
  for (const next of LEGAL_CHAIN) {
    const outcome = await h.attempt(session, next)
    assert.equal(outcome.decision.kind, 'allow')
    assert.equal(outcome.nextCalls, 1)
    assert.deepEqual(invariantViolations(prev, next), [])
    prev = next
  }
})

test('stale reminders keep changing at 10/20/30/40 steps past the old 30-step cliff', async () => {
  const h = await mount()
  const session = {}
  assert.equal((await h.attempt(session, REPLAY_INITIAL)).decision.kind, 'allow')
  const contextText = () => h.contexts.get('todo:current').text(contextWith(session))

  const atBoundary = new Map()
  for (let step = 1; step <= 40; step++) {
    h.drive(session, { type: 'step/start', data: {} })
    if (step === 9) assert.doesNotMatch(contextText(), /stale/i)
    if (step % 10 === 0) atBoundary.set(step, contextText())
  }

  for (const boundary of [10, 20, 30, 40]) assert.ok(atBoundary.get(boundary).includes(`${boundary} steps`))
  assert.equal(new Set(atBoundary.values()).size, 4)
  assert.notEqual(atBoundary.get(40), atBoundary.get(30))

  assert.equal((await h.attempt(session, REPLAY_INITIAL)).decision.kind, 'allow')
  assert.doesNotMatch(contextText(), /stale/i)
})

test('unloading the plugin removes every registration and restores stock todo_write behavior', async () => {
  const h = await mount()
  const session = {}
  assert.equal(h.sections.size, 1)
  assert.equal(h.contexts.size, 1)
  assert.equal(h.projectionRegistered(), true)
  const gated = await h.attempt(session, [todo('a', 'completed')])
  assert.equal(gated.decision.kind, 'deny')
  assert.equal(gated.nextCalls, 0)

  h.dispose()
  assert.equal(h.handlers.has('tools/pre-execute'), false)
  assert.equal(h.handlers.has('agent/turn-stopping'), false)
  assert.equal(h.sections.size, 0)
  assert.equal(h.contexts.size, 0)
  assert.equal(h.projectionRegistered(), false)

  const stock = await h.attempt(session, [todo('a', 'completed')])
  assert.equal(stock.decision.kind, 'allow')
  assert.equal(stock.nextCalls, 1)
})

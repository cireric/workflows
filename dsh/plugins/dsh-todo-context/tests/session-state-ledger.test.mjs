import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import { PARALLEL_DESCRIPTION, contextWith, inboxSpliced, mount, todo } from './session-state-ledger.host.mjs'

const emptyState = () => ({
  todos: [],
  stepsSinceWrite: 0,
  lastWriteAudit: null,
  guardFired: false,
  writeSeq: 0,
})

test('todo ledger is per session and carries todos, stepsSinceWrite, lastWriteAudit, guardFired and writeSeq', async () => {
  const h = await mount()
  const a = {}
  const b = {}
  assert.deepEqual(h.stateOf(a), emptyState())

  assert.equal((await h.attempt(a, [todo('a1', 'in_progress'), todo('a2', 'pending')])).decision.kind, 'allow')
  assert.equal((await h.attempt(b, [todo('b1', 'in_progress')])).decision.kind, 'allow')

  assert.deepEqual(h.stateOf(a).todos, [todo('a1', 'in_progress'), todo('a2', 'pending')])
  assert.deepEqual(h.stateOf(b).todos, [todo('b1', 'in_progress')])
  assert.equal(h.stateOf(a).writeSeq, 1)
  assert.equal(h.stateOf(b).writeSeq, 1)
  assert.equal(h.stateOf(a).guardFired, false)
  assert.notEqual(h.stateOf(a).lastWriteAudit, null)

  for (let index = 0; index < 10; index++) h.drive(a, { type: 'step/start', data: {} })
  assert.equal(h.stateOf(a).stepsSinceWrite, 10)
  assert.equal(h.stateOf(b).stepsSinceWrite, 0)

  const textA = h.contexts.get('todo:current').text(contextWith(a))
  const textB = h.contexts.get('todo:current').text(contextWith(b))
  assert.match(textA, /at least 10 steps/)
  assert.doesNotMatch(textB, /stale/i)
  assert.match(textA, /"a1"/)
  assert.doesNotMatch(textA, /"b1"/)
  assert.match(textB, /"b1"/)

  await h.attempt(b, [todo('b1', 'in_progress'), todo('b2', 'pending')])
  assert.equal(h.stateOf(a).stepsSinceWrite, 10)
  assert.equal(h.stateOf(a).writeSeq, 1)
  assert.equal(h.stateOf(b).stepsSinceWrite, 0)
  assert.equal(h.stateOf(b).writeSeq, 2)
})

test('turn/start resets the whole ledger for its session only; the next first write is a first write', async () => {
  const h = await mount()
  const a = {}
  const b = {}
  await h.attempt(a, [todo('a1', 'in_progress'), todo('a2', 'pending')])
  await h.attempt(b, [todo('b1', 'in_progress')])
  for (let index = 0; index < 4; index++) h.drive(a, { type: 'step/start', data: {} })
  h.drive(a, inboxSpliced({ source: { kind: 'dsh-todo-context', form: 'notice', summary: 'x' } }))
  await h.attempt(a, [todo('a1', 'completed'), todo('a2', 'in_progress')])
  assert.equal(h.stateOf(a).guardFired, true)
  assert.equal(h.stateOf(a).writeSeq, 2)
  assert.equal(h.stateOf(a).stepsSinceWrite, 0)
  assert.notEqual(h.stateOf(a).lastWriteAudit, null)

  const denied = await h.attempt(a, [todo('a1', 'completed'), todo('a2', 'completed'), todo('a3', 'completed')])
  assert.equal(denied.decision.kind, 'deny')
  assert.ok(denied.decision.reason.includes(plugin.AUDIT_CODES.H1))

  const bBefore = JSON.stringify(h.stateOf(b))
  h.drive(a, { type: 'turn/start', data: { turn: 2 } })
  assert.deepEqual(h.stateOf(a), emptyState())
  assert.equal(JSON.stringify(h.stateOf(b)), bBefore)

  const first = await h.attempt(a, [todo('fresh', 'completed')])
  assert.equal(first.decision.kind, 'deny')
  assert.ok(first.decision.reason.includes(plugin.AUDIT_CODES.H5))
  assert.equal(h.stateOf(a).lastWriteAudit, null)
  assert.equal(h.stateOf(a).writeSeq, 0)
  assert.equal(h.stateOf(a).stepsSinceWrite, 0)
  assert.equal(h.stateOf(a).guardFired, false)
})

test('accepted writes bump writeSeq and reset stepsSinceWrite; denied writes leave the ledger byte-identical', async () => {
  const h = await mount()
  const session = {}
  await h.attempt(session, [todo('a1', 'in_progress'), todo('a2', 'pending')])
  assert.equal(h.stateOf(session).writeSeq, 1)
  assert.equal(h.stateOf(session).stepsSinceWrite, 0)

  for (let index = 0; index < 3; index++) h.drive(session, { type: 'step/start', data: {} })
  assert.equal(h.stateOf(session).stepsSinceWrite, 3)
  const allowed = await h.attempt(session, [todo('a1', 'completed'), todo('a2', 'in_progress')])
  assert.deepEqual(allowed.decision, { kind: 'allow' })
  assert.equal(h.stateOf(session).writeSeq, 2)
  assert.equal(h.stateOf(session).stepsSinceWrite, 0)
  assert.deepEqual(h.stateOf(session).lastWriteAudit, {
    newlyCompleted: 1,
    completedFromPending: 0,
    singleActiveViolations: [],
    parallelSafeViolations: [],
  })

  const noop = await h.attempt(session, [todo('a1', 'completed'), todo('a2', 'in_progress')])
  assert.deepEqual(noop.decision, { kind: 'allow' })
  assert.equal(h.stateOf(session).writeSeq, 3)
  assert.equal(h.stateOf(session).stepsSinceWrite, 0)
  assert.equal(noop.nextCalls, 1)
  assert.deepEqual(h.stateOf(session).lastWriteAudit, {
    newlyCompleted: 0,
    completedFromPending: 0,
    singleActiveViolations: [],
    parallelSafeViolations: [],
  })

  for (let index = 0; index < 4; index++) h.drive(session, { type: 'step/start', data: {} })
  const before = JSON.stringify(h.stateOf(session))
  const beforeRef = h.stateOf(session)
  const beforeAudit = h.stateOf(session).lastWriteAudit
  const denied = await h.attempt(session, [todo('a1', 'completed'), todo('a2', 'in_progress'), todo('a3', 'completed')])
  assert.equal(denied.decision.kind, 'deny')
  assert.equal(denied.nextCalls, 0)
  assert.equal(JSON.stringify(h.stateOf(session)), before)
  assert.equal(h.stateOf(session), beforeRef)
  assert.equal(h.stateOf(session).writeSeq, 3)
  assert.equal(h.stateOf(session).stepsSinceWrite, 4)
  assert.equal(h.stateOf(session).lastWriteAudit, beforeAudit)

  h.drive(session, { type: 'step/start', data: {} })
  assert.equal(h.stateOf(session).stepsSinceWrite, 5)
})

test('lastWriteAudit keeps separate single-active and parallel-safe violation views', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe' }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  await h.attempt(session, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  const first = h.stateOf(session).lastWriteAudit
  assert.equal(first.singleActiveViolations.some(entry => entry.code === plugin.AUDIT_CODES.H3), true)
  assert.deepEqual(first.parallelSafeViolations, [])

  await h.attempt(session, [todo('a', 'completed'), todo('b', 'completed')], { description: PARALLEL_DESCRIPTION })
  const second = h.stateOf(session).lastWriteAudit
  assert.equal(second.newlyCompleted, 2)
  assert.equal(second.singleActiveViolations.some(entry => entry.code === plugin.AUDIT_CODES.H1), true)
  assert.deepEqual(second.parallelSafeViolations, [])
})

test('stateVersion is 4 and invalid or old persisted state reads back as the empty state without throwing', async () => {
  const h = await mount()
  assert.equal(h.definition.stateVersion, 4)

  const good = {
    todos: [todo('a', 'pending')],
    stepsSinceWrite: 2,
    lastWriteAudit: {
      newlyCompleted: 1,
      completedFromPending: 0,
      singleActiveViolations: [{ code: plugin.AUDIT_CODES.H1, count: 2, contents: ['a', 'b'] }],
      parallelSafeViolations: [],
    },
    guardFired: true,
    writeSeq: 5,
  }
  assert.deepEqual(h.definition.stateSchema.parse(good), good)

  const badStates = [
    { todos: [todo('a', 'pending')], stepsSinceWrite: 2, lastWriteAudit: null },
    { ...emptyState(), todos: 'not-an-array' },
    { ...emptyState(), todos: [{ content: 42, status: 'pending' }] },
    { ...emptyState(), todos: [{ content: 'a', status: 'blocked' }] },
    { ...emptyState(), lastWriteAudit: { newlyCompleted: 1, completedFromPending: 0, singleActiveViolations: [], parallelSafeViolations: [null] } },
    { ...emptyState(), lastWriteAudit: { newlyCompleted: 1, completedFromPending: 0, singleActiveViolations: [] } },
    { ...emptyState(), lastWriteAudit: 'nope' },
    null,
    undefined,
    7,
  ]
  for (const bad of badStates) {
    const before = h.warnings.length
    const parsed = h.definition.stateSchema.parse(bad)
    assert.deepEqual(parsed, emptyState())
    assert.ok(h.warnings.length > before, `logged invalid state ${JSON.stringify(bad)}`)
  }

  // The empty fallback continues the machine: a normal write is accepted.
  const session = {}
  h.drive(session, { type: 'todo/write', data: { todos: [todo('fresh', 'pending')] } })
  assert.equal(h.stateOf(session).writeSeq, 1)
  assert.deepEqual(h.stateOf(session).todos, [todo('fresh', 'pending')])
})

test('guardFired is session-keyed ledger state and resets on turn/start', async () => {
  const h = await mount()
  const a = {}
  const b = {}
  await h.attempt(a, [todo('a1', 'in_progress')])
  await h.attempt(b, [todo('b1', 'in_progress')])

  const steered = []
  const agentA = {
    session: a,
    steer: (message) => {
      steered.push(['a', message])
      h.drive(a, inboxSpliced(message))
    },
  }
  const agentB = {
    session: b,
    steer: (message) => {
      steered.push(['b', message])
      h.drive(b, inboxSpliced(message))
    },
  }
  const handler = h.handlers.get('agent/turn-stopping')

  handler({ agent: agentA, turn: 1 })
  assert.equal(steered.length, 1)
  assert.equal(h.stateOf(a).guardFired, true)
  assert.equal(h.stateOf(b).guardFired, false)

  handler({ agent: agentA, turn: 1 })
  assert.equal(steered.length, 1)

  handler({ agent: { session: a, steer: message => steered.push(['a2', message]) }, turn: 1 })
  assert.equal(steered.length, 1, 'a different agent on the same session must not bypass guardFired')

  handler({ agent: agentB, turn: 1 })
  assert.equal(steered.length, 2)
  assert.equal(h.stateOf(b).guardFired, true)

  h.drive(a, { type: 'turn/start', data: { turn: 2 } })
  assert.equal(h.stateOf(a).guardFired, false)
  assert.equal(h.stateOf(b).guardFired, true)

  await h.attempt(a, [todo('a1', 'in_progress')])
  handler({ agent: agentA, turn: 2 })
  assert.equal(steered.length, 3)
})

test('all registrations are disposed through ctx and unload restores stock todo_write behavior', async () => {
  const h = await mount()
  const session = {}
  const before = await h.attempt(session, [todo('a', 'completed')])
  assert.equal(before.decision.kind, 'deny')
  assert.equal(before.nextCalls, 0)

  h.dispose()
  assert.equal(h.handlers.has('tools/pre-execute'), false)
  assert.equal(h.handlers.has('agent/turn-stopping'), false)
  assert.equal(h.sections.size, 0)
  assert.equal(h.contexts.size, 0)

  const after = await h.attempt(session, [todo('a', 'completed')])
  assert.deepEqual(after.decision, { kind: 'allow' })
  assert.equal(after.nextCalls, 1)
})

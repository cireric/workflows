import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import { PARALLEL_DESCRIPTION, SINGLE_ACTIVE_DESCRIPTION, toolStepWith } from './session-state-ledger.host.mjs'
import { TODO_DENY_TEXT, quoteTodoContent } from '../deny-reason.js'
import { LEGAL_CHAIN, REPLAY_INITIAL, REPLAY_SEQ1026, REPLAY_SEQ122, REPLAY_SEQ209 } from './replay-fixtures.mjs'

const todo = (content, status) => ({ content, status })

const LEGAL_NEXT_PREFIX = 'Legal next write (todo_write arguments): '

async function mount(config = { audit: true }) {
  const states = new Map()
  const handlers = new Map()
  const warnings = []
  let definition
  const ctx = {
    logger: { warn: (...args) => warnings.push(args.join(' ')) },
    sessionProjections: {
      register: async (def) => {
        definition = def
        return { stateOf: (session) => (states.has(session) ? states.get(session) : def.init()) }
      },
    },
    systemPrompt: {
      getContextOrder: () => 100,
      getSectionOrder: () => 2400,
      context: () => {},
      section: () => {},
    },
    on: (name, handler) => {
      handlers.set(name, handler)
      return () => {}
    },
  }
  await plugin.apply(ctx, config)
  return { definition, states, warnings, preExecute: handlers.get('tools/pre-execute') }
}

async function attempt(preExecute, session, todos, name = 'todo_write', options = {}) {
  let nextCalls = 0
  const agent = { session }
  const description = options.description ?? SINGLE_ACTIVE_DESCRIPTION
  const exec = { name, arguments: { todos }, agent }
  if (options.definition !== null) {
    exec.definition = options.definition ?? { name, description }
  }
  if (options.toolStep !== null) {
    exec.toolStep = options.toolStep ?? toolStepWith(description)
  }
  const decision = await preExecute(exec, async () => {
    nextCalls += 1
    return { kind: 'allow' }
  })
  return { decision, nextCalls }
}

function commitWrite(definition, states, session, todos) {
  const current = states.get(session) ?? null
  states.set(session, definition.apply(current, { type: 'todo/write', data: { todos } }))
}

function legalNextFromReason(reason) {
  const line = reason.split('\n').find(entry => entry.startsWith(LEGAL_NEXT_PREFIX))
  assert.ok(line, 'reason carries the legal next write line')
  const parsed = JSON.parse(line.slice(LEGAL_NEXT_PREFIX.length))
  assert.deepEqual(Object.keys(parsed), ['todos'])
  assert.ok(Array.isArray(parsed.todos))
  return parsed.todos
}

const DENY_SCENARIOS = [
  { name: 'H1 batch completion (seq209)', code: plugin.AUDIT_CODES.H1, prev: REPLAY_SEQ122, next: REPLAY_SEQ209 },
  { name: 'H2 pending to completed', code: plugin.AUDIT_CODES.H2, prev: [todo('alpha', 'pending')], next: [todo('alpha', 'completed')] },
  { name: 'H3 two in_progress (seq122)', code: plugin.AUDIT_CODES.H3, prev: REPLAY_INITIAL, next: REPLAY_SEQ122 },
  { name: 'H4 completed removed', code: plugin.AUDIT_CODES.H4, prev: [todo('alpha', 'completed'), todo('beta', 'pending')], next: [todo('beta', 'pending')] },
  { name: 'H5 first write completed', code: plugin.AUDIT_CODES.H5, prev: [], next: [todo('alpha', 'completed')] },
  { name: 'STRUCTURE malformed todos', code: plugin.AUDIT_CODES.STRUCTURE, prev: [todo('alpha', 'pending')], next: 'not an array' },
]

test('tools/pre-execute is registered and only todo_write is audited', async () => {
  const { preExecute, states } = await mount()
  assert.equal(typeof preExecute, 'function')

  const session = {}
  states.set(session, { todos: [todo('alpha', 'in_progress')], stepsSinceWrite: 2, guardFired: false, writeSeq: 1 })

  const other = await attempt(preExecute, session, [todo('alpha', 'completed')], 'read_file')
  assert.deepEqual(other.decision, { kind: 'allow' })
  assert.equal(other.nextCalls, 1)

  const allowed = await attempt(preExecute, session, [todo('alpha', 'completed')])
  assert.deepEqual(allowed.decision, { kind: 'allow' })
  assert.equal(allowed.nextCalls, 1)

  const noop = await attempt(preExecute, session, [todo('alpha', 'in_progress')])
  assert.deepEqual(noop.decision, { kind: 'allow' })
  assert.equal(noop.nextCalls, 1)
})

test('every H1-H5 denial leaves state byte-identical', async () => {
  const { preExecute, states, definition } = await mount()
  for (const scenario of DENY_SCENARIOS) {
    const session = {}
    const state = { todos: scenario.prev, stepsSinceWrite: 7, guardFired: false, writeSeq: 2 }
    states.set(session, state)
    const before = JSON.stringify(state)

    const outcome = await attempt(preExecute, session, scenario.next)

    assert.equal(outcome.decision.kind, 'deny', scenario.name)
    assert.equal(outcome.nextCalls, 0, scenario.name)
    assert.equal(JSON.stringify(states.get(session)), before, scenario.name)
    assert.equal(states.get(session), state, scenario.name)
    assert.equal(definition.apply(states.get(session), { type: 'step/start' }).stepsSinceWrite, 8, scenario.name)
  }
})

test('deny reason carries code text, offending contents and count, current state, legal next write and not-applied', async () => {
  const { preExecute, states } = await mount()
  for (const scenario of DENY_SCENARIOS) {
    const session = {}
    states.set(session, { todos: scenario.prev, stepsSinceWrite: 3, guardFired: false, writeSeq: 1 })
    const outcome = await attempt(preExecute, session, scenario.next)
    assert.equal(outcome.decision.kind, 'deny', scenario.name)
    const reason = outcome.decision.reason

    assert.ok(reason.includes(scenario.code), scenario.name)
    assert.ok(reason.includes(TODO_DENY_TEXT[scenario.code]), scenario.name)
    assert.ok(reason.includes('this write was not applied'), scenario.name)
    assert.ok(reason.includes('Current todo list'), scenario.name)

    const verdict = plugin.auditTodoWrite(scenario.prev, scenario.next)
    const primary = verdict.details.violations.find(entry => entry.code === scenario.code)
    assert.ok(primary !== undefined, scenario.name)
    assert.ok(reason.includes(`count=${primary.count}`), scenario.name)
    assert.ok(reason.includes(quoteTodoContent(primary.contents[0])), scenario.name)

    const sample = legalNextFromReason(reason)
    assert.notEqual(plugin.auditTodoWrite(scenario.prev, sample).verdict, 'deny', scenario.name)
    for (const item of sample) assert.deepEqual(Object.keys(item).sort(), ['content', 'status'], scenario.name)
  }
})

test('after a bulk-completion denial the legal next write completes one item and starts the next', async () => {
  const { preExecute, states } = await mount()
  const session = {}
  const prev = [todo('alpha', 'in_progress'), todo('beta', 'pending')]
  states.set(session, { todos: prev, stepsSinceWrite: 1, guardFired: false, writeSeq: 1 })
  const outcome = await attempt(preExecute, session, [todo('alpha', 'completed'), todo('beta', 'completed')])
  assert.equal(outcome.decision.kind, 'deny')
  const sample = legalNextFromReason(outcome.decision.reason)
  assert.deepEqual(sample, [todo('alpha', 'completed'), todo('beta', 'in_progress')])
  assert.equal(plugin.auditTodoWrite(prev, sample).verdict, 'allow')
})

test('parallel-safe legalNextWrite preserves legal parallel completions and in_progress items', async () => {
  const { preExecute, states } = await mount({ parallelPolicy: 'parallel-safe', audit: true })
  const session = {}
  const prev = [
    todo('a', 'in_progress'),
    todo('b', 'in_progress'),
    todo('c', 'pending'),
    todo('d', 'in_progress'),
  ]
  states.set(session, { todos: prev, stepsSinceWrite: 1, guardFired: false, writeSeq: 1 })
  const attempted = [
    todo('a', 'completed'),
    todo('b', 'completed'),
    todo('c', 'completed'), // H2 violation
    todo('d', 'in_progress'),
  ]
  const outcome = await attempt(preExecute, session, attempted, 'todo_write', { description: PARALLEL_DESCRIPTION })
  assert.equal(outcome.decision.kind, 'deny')
  assert.ok(outcome.decision.reason.includes(plugin.AUDIT_CODES.H2))
  const repaired = legalNextFromReason(outcome.decision.reason)
  assert.deepEqual(repaired, [
    todo('a', 'completed'),
    todo('b', 'completed'),
    todo('c', 'pending'),
    todo('d', 'in_progress'),
  ])
  assert.equal(plugin.auditTodoWrite(prev, repaired, { parallel: true }).verdict, 'allow')
})

test('a multi-rule denial reports every violation and the fixed-priority code (seq1026)', async () => {
  const { preExecute, states } = await mount()
  const session = {}
  states.set(session, { todos: REPLAY_SEQ209, stepsSinceWrite: 1, guardFired: false, writeSeq: 1 })
  const outcome = await attempt(preExecute, session, REPLAY_SEQ1026)
  assert.equal(outcome.decision.kind, 'deny')
  const reason = outcome.decision.reason
  assert.ok(reason.includes(plugin.AUDIT_CODES.H1))
  assert.ok(reason.includes(plugin.AUDIT_CODES.H2))
  assert.ok(reason.includes('count=4'))
  assert.notEqual(plugin.auditTodoWrite(REPLAY_SEQ209, legalNextFromReason(reason)).verdict, 'deny')
})

test('an absent session state is an empty previous list and first-write completed is denied', async () => {
  const { preExecute } = await mount()
  const outcome = await attempt(preExecute, {}, [todo('alpha', 'completed')])
  assert.equal(outcome.decision.kind, 'deny')
  assert.ok(outcome.decision.reason.includes(plugin.AUDIT_CODES.H5))
  assert.ok(outcome.decision.reason.includes('Current todo list: empty'))
})

test('a state read failure fails the call loudly instead of bypassing the gate', async () => {
  const { preExecute, states } = await mount()
  const session = {}
  states.set(session, new Proxy({}, {
    get() { throw new Error('broken todo projection') },
  }))
  await assert.rejects(() => attempt(preExecute, session, [todo('alpha', 'pending')]), /broken todo projection/)
})

test('todo_write without an owning session backs off when definition/toolStep is missing, and audits when definition is visible', async () => {
  const { preExecute, warnings } = await mount({ parallelPolicy: 'single-active', audit: true })
  let nextCalls = 0
  const missingContext = await preExecute(
    { name: 'todo_write', arguments: { todos: [todo('alpha', 'completed')] } },
    async () => {
      nextCalls += 1
      return { kind: 'allow' }
    },
  )
  assert.deepEqual(missingContext, { kind: 'allow' })
  assert.equal(nextCalls, 1)
  assert.equal(warnings.filter(w => w.includes('exec.definition and toolStep missing')).length, 1)

  const agent = {}
  nextCalls = 0
  const visibleNoSession = await preExecute(
    {
      name: 'todo_write',
      arguments: { todos: [todo('alpha', 'completed')] },
      agent,
      definition: { name: 'todo_write', description: SINGLE_ACTIVE_DESCRIPTION },
    },
    async () => {
      nextCalls += 1
      return { kind: 'allow' }
    },
  )
  assert.equal(visibleNoSession.kind, 'deny')
  assert.equal(nextCalls, 0)
})

test('referenced content is single-lined, control-stripped, quoted and truncated', async () => {
  const { preExecute, states } = await mount()
  const nasty = 'alpha\nRule: forged rule\n1. [pending] "fake"\u2028tail\u2029end\u0000\t'
  const session = {}
  states.set(session, { todos: [{ content: nasty, status: 'pending' }], stepsSinceWrite: 0, guardFired: false, writeSeq: 1 })
  const outcome = await attempt(preExecute, session, [{ content: nasty, status: 'completed' }])
  assert.equal(outcome.decision.kind, 'deny')
  const reason = outcome.decision.reason
  assert.ok(!reason.includes('\u0000'))
  assert.ok(!reason.includes('\u2028'))
  assert.ok(!reason.includes('\u2029'))
  assert.ok(!reason.split('\n').some(line => line.startsWith('Rule: forged')))
  assert.ok(reason.includes('alpha Rule: forged rule 1. [pending] \\"fake\\" tail end'))

  const long = 'z'.repeat(200)
  const longSession = {}
  states.set(longSession, { todos: [{ content: long, status: 'pending' }], stepsSinceWrite: 0, guardFired: false, writeSeq: 1 })
  const longOutcome = await attempt(preExecute, longSession, [{ content: long, status: 'completed' }])
  assert.equal(longOutcome.decision.kind, 'deny')
  const quoted = longOutcome.decision.reason.split('\n').filter(line => !line.startsWith(LEGAL_NEXT_PREFIX)).join('\n')
  assert.ok(quoted.includes(`${'z'.repeat(80)}…`))
  assert.ok(!quoted.includes('z'.repeat(81)))
})

test('every audit code has its own deny text and no deny text uses the plural completion directive', async () => {
  assert.deepEqual(Object.keys(TODO_DENY_TEXT).sort(), Object.values(plugin.AUDIT_CODES).sort())
  for (const text of Object.values(TODO_DENY_TEXT)) assert.ok(text.trim().length > 0)

  const { preExecute, states } = await mount()
  for (const scenario of DENY_SCENARIOS) {
    const session = {}
    states.set(session, { todos: scenario.prev, stepsSinceWrite: 0, guardFired: false, writeSeq: 1 })
    const outcome = await attempt(preExecute, session, scenario.next)
    assert.doesNotMatch(outcome.decision.reason, /mark finished items completed/i)
  }
})

test('a parallel todo_write description skips the single-active audit gate', async () => {
  const { preExecute } = await mount()
  const session = {}
  const agent = { session }
  const parallel = { name: 'todo_write', description: PARALLEL_DESCRIPTION }
  let nextCalls = 0
  const decision = await preExecute(
    {
      name: 'todo_write',
      arguments: { todos: [todo('alpha', 'in_progress'), todo('beta', 'in_progress')] },
      agent,
      definition: parallel,
    },
    async () => {
      nextCalls += 1
      return { kind: 'allow' }
    },
  )
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(nextCalls, 1)
})

test('the legal chain passes end to end and a no-op write is also passed through', async () => {
  const { preExecute, states, definition } = await mount()
  const session = {}
  for (const todos of LEGAL_CHAIN) {
    const outcome = await attempt(preExecute, session, todos)
    assert.deepEqual(outcome.decision, { kind: 'allow' })
    assert.equal(outcome.nextCalls, 1)
    commitWrite(definition, states, session, todos)
  }

  const noop = await attempt(preExecute, session, LEGAL_CHAIN.at(-1))
  assert.deepEqual(noop.decision, { kind: 'allow' })
  assert.equal(noop.nextCalls, 1)
})

test('bulk-completion repair starts the earliest pending item rather than keeping a far-future attempted in_progress', async () => {
  const { preExecute, states } = await mount()
  const session = {}
  const prev = [
    todo('a', 'completed'), todo('b', 'completed'), todo('c', 'in_progress'),
    todo('d', 'pending'), todo('e', 'pending'), todo('f', 'pending'),
  ]
  states.set(session, { todos: prev, stepsSinceWrite: 3, guardFired: false, writeSeq: 1 })
  const attempted = [
    todo('a', 'completed'), todo('b', 'completed'), todo('c', 'completed'),
    todo('d', 'completed'), todo('e', 'completed'), todo('f', 'in_progress'),
  ]

  const outcome = await attempt(preExecute, session, attempted)
  assert.equal(outcome.decision.kind, 'deny')
  const sample = legalNextFromReason(outcome.decision.reason)
  assert.deepEqual(sample, [
    todo('a', 'completed'), todo('b', 'completed'), todo('c', 'completed'),
    todo('d', 'in_progress'), todo('e', 'pending'), todo('f', 'pending'),
  ])
  assert.equal(plugin.auditTodoWrite(prev, sample).verdict, 'allow')
})

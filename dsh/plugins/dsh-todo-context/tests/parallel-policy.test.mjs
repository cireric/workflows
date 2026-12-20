import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import {
  PARALLEL_DESCRIPTION,
  SINGLE_ACTIVE_DESCRIPTION,
  contextWith,
  mount,
  todo,
} from './session-state-ledger.host.mjs'

const LEGAL_NEXT_PREFIX = 'Legal next write (todo_write todos array): '

function legalNextFromReason(reason) {
  const line = reason.split('\n').find(entry => entry.startsWith(LEGAL_NEXT_PREFIX))
  assert.ok(line, 'reason carries the legal next write line')
  return JSON.parse(line.slice(LEGAL_NEXT_PREFIX.length))
}

function guardAgent(h, session) {
  const steered = []
  const agent = {
    session,
    steer: message => {
      steered.push(message)
      h.drive(session, { type: 'agent/inbox/spliced', data: { target: 'next-step', start: 0, inserted: [message] } })
    },
  }
  return { agent, steered }
}

test('auto policy keeps the legacy parallel backoff and warns once to opt in', async () => {
  const h = await mount({ parallelPolicy: 'auto' }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  const allowed = await h.attempt(session, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  assert.equal(allowed.decision.kind, 'allow')
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, PARALLEL_DESCRIPTION)), '')
  for (let index = 0; index < 10; index++) h.drive(session, { type: 'step/start', data: {} })
  const text = h.contexts.get('todo:current').text(contextWith(session, PARALLEL_DESCRIPTION))
  assert.match(text, /Current todo list/)
  assert.doesNotMatch(text, /Todo list stale/)
  const { agent, steered } = guardAgent(h, session)
  h.handlers.get('agent/turn-stopping')({ agent, turn: 1 })
  assert.equal(steered.length, 0)
  assert.equal(h.warnings.filter(w => w.includes('parallel todo_write detected while parallelPolicy is "auto"')).length, 1)
})

test('description classification requires an unambiguous host clause', () => {
  const { classifyTodoDescription } = plugin
  assert.equal(classifyTodoDescription(PARALLEL_DESCRIPTION), 'parallel')
  assert.equal(classifyTodoDescription(SINGLE_ACTIVE_DESCRIPTION), 'single-active')
  assert.equal(classifyTodoDescription(PARALLEL_DESCRIPTION.replace(/\s+/g, '   ')), 'parallel')
  assert.equal(classifyTodoDescription('... several ...'), 'unknown')
  assert.equal(classifyTodoDescription('... exactly one ...'), 'unknown')
  assert.equal(classifyTodoDescription(`${PARALLEL_DESCRIPTION} ${SINGLE_ACTIVE_DESCRIPTION}`), 'unknown')
  assert.equal(classifyTodoDescription(undefined), 'unknown')
  assert.equal(classifyTodoDescription(null), 'unknown')
  assert.equal(classifyTodoDescription(42), 'unknown')
  assert.equal(plugin.isParallelDescription(PARALLEL_DESCRIPTION), true)
  assert.equal(plugin.isParallelDescription('... several ...'), false)
})

test('default policy enables parallel-safe guidance for a parallel todo_write', async () => {
  const h = await mount({}, { description: PARALLEL_DESCRIPTION })
  const session = {}
  assert.equal(
    h.sections.get('todo:contract').text(contextWith(session, PARALLEL_DESCRIPTION)),
    plugin.TODO_PARALLEL_CONTRACT_TEXT,
  )
  assert.equal(h.warnings.filter(w => w.includes('parallelPolicy is "auto"')).length, 0)
})

test('unrecognized todo_write descriptions back off with one diagnostic', async () => {
  const description = 'Record and update a task list.'
  const h = await mount({ parallelPolicy: 'parallel-safe' }, { description })
  const session = {}
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, description)), '')
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, description)), '')
  assert.equal(h.warnings.filter(w => w.includes('unrecognized todo_write description')).length, 1)
  const attempt = await h.attempt(session, [todo('a', 'completed')], { description })
  assert.equal(attempt.decision.kind, 'allow')
  assert.equal(h.warnings.filter(w => w.includes('unrecognized todo_write description')).length, 1)
})

test('parallel-safe policy adds a parallel contract and neutral stale text without enabling the gate', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe' }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, PARALLEL_DESCRIPTION)), plugin.TODO_PARALLEL_CONTRACT_TEXT)
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, SINGLE_ACTIVE_DESCRIPTION)), plugin.TODO_CONTRACT_TEXT)

  const allowed = await h.attempt(session, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  assert.equal(allowed.decision.kind, 'allow')
  assert.equal(allowed.nextCalls, 1)
  for (let index = 0; index < 10; index++) h.drive(session, { type: 'step/start', data: {} })
  const text = h.contexts.get('todo:current').text(contextWith(session, PARALLEL_DESCRIPTION))
  assert.match(text, /at least 10 steps/)
  assert.match(text, /reconcile the list/)
  assert.doesNotMatch(text, /set the next item in_progress/)
  const { agent, steered } = guardAgent(h, session)
  h.handlers.get('agent/turn-stopping')({ agent, turn: 1 })
  assert.equal(steered.length, 0)

  const plain = {}
  assert.equal((await h.attempt(plain, [todo('x', 'pending')], { description: PARALLEL_DESCRIPTION })).decision.kind, 'allow')
  assert.equal((await h.attempt(plain, [todo('x', 'completed')], { description: PARALLEL_DESCRIPTION })).decision.kind, 'allow')
})

test('parallel-safe opt-in audit relaxes H1 and H3 but still rejects H2 with a parallel-valid repair', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe', audit: true }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  const start = await h.attempt(session, [todo('a', 'pending')], { description: PARALLEL_DESCRIPTION })
  assert.equal(start.decision.kind, 'allow')
  const denied = await h.attempt(session, [todo('a', 'completed')], { description: PARALLEL_DESCRIPTION })
  assert.equal(denied.decision.kind, 'deny')
  assert.ok(denied.decision.reason.includes(plugin.AUDIT_CODES.H2))
  assert.equal(denied.nextCalls, 0)
  const repaired = legalNextFromReason(denied.decision.reason)
  assert.notEqual(plugin.auditTodoWrite([todo('a', 'pending')], repaired, { parallel: true }).verdict, 'deny')

  const both = await h.attempt(session, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  assert.equal(both.decision.kind, 'allow')
  const completeBoth = await h.attempt(session, [todo('a', 'completed'), todo('b', 'completed')], { description: PARALLEL_DESCRIPTION })
  assert.equal(completeBoth.decision.kind, 'allow')
})

test('parallel-safe guard is opt-in and only fires once the list is stale', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe', guard: true, staleAfterSteps: 10 }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  await h.attempt(session, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  const { agent, steered } = guardAgent(h, session)
  const handler = h.handlers.get('agent/turn-stopping')
  handler({ agent, turn: 1 })
  assert.equal(steered.length, 0)
  for (let index = 0; index < 10; index++) h.drive(session, { type: 'step/start', data: {} })
  handler({ agent, turn: 1 })
  assert.equal(steered.length, 1)
  assert.match(steered[0].content[0].text, /stale for at least 10 steps/)
  assert.match(steered[0].content[0].text, /several in_progress items are allowed in parallel/)
  handler({ agent, turn: 1 })
  assert.equal(steered.length, 1)
})

test('single-active policy forces contract without automatic gate; audit opts in', async () => {
  const policyConfig = { parallelPolicy: 'single-active' }
  const h = await mount(policyConfig, { description: PARALLEL_DESCRIPTION })
  const session = {}
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, PARALLEL_DESCRIPTION)), plugin.TODO_CONTRACT_TEXT)
  const allowed = await h.attempt(session, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  assert.equal(allowed.decision.kind, 'allow')
  const h2 = await mount({ ...policyConfig, audit: true }, { description: PARALLEL_DESCRIPTION })
  const denied = await h2.attempt({}, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  assert.equal(denied.decision.kind, 'deny')
  assert.ok(denied.decision.reason.includes(plugin.AUDIT_CODES.H3))
})

test('off policy leaves only todo:current list display and disables gate/guard', async () => {
  const h = await mount({ parallelPolicy: 'off' }, { description: SINGLE_ACTIVE_DESCRIPTION })
  const session = {}
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, SINGLE_ACTIVE_DESCRIPTION)), '')
  const allowed = await h.attempt(session, [todo('a', 'completed')], { description: SINGLE_ACTIVE_DESCRIPTION })
  assert.equal(allowed.decision.kind, 'allow')
  assert.match(h.contexts.get('todo:current').text(contextWith(session)), /Current todo list/)
  const { agent, steered } = guardAgent(h, session)
  h.handlers.get('agent/turn-stopping')({ agent, turn: 1 })
  assert.equal(steered.length, 0)
})

test('missing toolSet backs off in auto and records one diagnostic', async () => {
  const h = await mount({ parallelPolicy: 'auto' }, { description: SINGLE_ACTIVE_DESCRIPTION })
  const session = {}
  assert.equal(h.sections.get('todo:contract').text({ scope: {} }), '')
  assert.equal(h.sections.get('todo:contract').text({ scope: {} }), '')
  assert.equal(h.warnings.filter(w => w.includes('todo_write mode unavailable (toolSet missing)')).length, 1)
  const allowed = await h.attempt(session, [todo('a', 'completed')], { toolSet: null })
  assert.equal(allowed.decision.kind, 'allow')
  assert.equal(h.warnings.filter(w => w.includes('todo_write mode unavailable (toolSet missing)')).length, 1)
})

test('auditTodoWrite parallel option relaxes H1/H3 while retaining H2/H4/H5', () => {
  const before = [todo('a', 'in_progress'), todo('b', 'in_progress'), todo('c', 'pending')]
  const after = [todo('a', 'completed'), todo('b', 'completed'), todo('c', 'in_progress')]
  assert.equal(plugin.auditTodoWrite(before, after).verdict, 'deny')
  assert.equal(plugin.auditTodoWrite(before, after, { parallel: true }).verdict, 'allow')
  assert.equal(plugin.auditTodoWrite([todo('a', 'pending')], [todo('a', 'completed')], { parallel: true }).verdict, 'deny')
  assert.equal(plugin.auditTodoWrite(null, [todo('a', 'completed')], { parallel: true }).verdict, 'deny')
  assert.equal(plugin.auditTodoWrite([todo('a', 'completed')], [], { parallel: true }).verdict, 'deny')
})

test('parallel contract maps only H2/H4/H5 and carries legal example', () => {
  assert.deepEqual(new Set(plugin.TODO_PARALLEL_CONTRACT_RULES.map(rule => rule.code)), new Set([
    plugin.AUDIT_CODES.H2,
    plugin.AUDIT_CODES.H4,
    plugin.AUDIT_CODES.H5,
  ]))
  const text = plugin.TODO_PARALLEL_CONTRACT_TEXT
  assert.match(text, /parallel work/)
  assert.match(text, /several items may be .in_progress. at once/i)
  assert.match(text, /only while those tasks are actively being worked on or verified/i)
  assert.match(text, /do not move a pending task to .in_progress. before you start it/i)
  assert.match(text, /one write may mark several completed only when the same verification already proved them/i)
  assert.match(text, /do not keep verified items open just to batch them later/i)
  for (const rule of plugin.TODO_PARALLEL_CONTRACT_RULES) assert.ok(text.includes(rule.text), rule.text)
  for (const rule of plugin.TODO_CONTRACT_RULES) {
    if ([plugin.AUDIT_CODES.H1, plugin.AUDIT_CODES.H3].includes(rule.code)) assert.ok(!text.includes(rule.text), rule.text)
  }
  const line = text.split('\n').find(entry => entry.includes('"status"'))
  const example = JSON.parse(line.slice(line.indexOf('[')))
  assert.deepEqual(example, plugin.TODO_PARALLEL_CONTRACT_EXAMPLE)
  assert.equal(example.filter(item => item.status === 'in_progress').length, 2)
  assert.equal(example.filter(item => item.status === 'pending').length, 1)
  assert.equal(plugin.auditTodoWrite(null, example, { parallel: true }).verdict, 'allow')
  assert.ok(!text.includes(JSON.stringify(plugin.TODO_CONTRACT_EXAMPLE)))
})

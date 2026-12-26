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

const LEGAL_NEXT_PREFIX = 'Legal next write (todo_write arguments): '

function legalNextFromReason(reason) {
  const line = reason.split('\n').find(entry => entry.startsWith(LEGAL_NEXT_PREFIX))
  assert.ok(line, 'reason carries the legal next write line')
  const parsed = JSON.parse(line.slice(LEGAL_NEXT_PREFIX.length))
  assert.deepEqual(Object.keys(parsed), ['todos'])
  return parsed.todos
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
})

test('default policy enables parallel-safe guidance for a parallel todo_write', async () => {
  const h = await mount({}, { description: PARALLEL_DESCRIPTION })
  const session = {}
  assert.equal(
    h.sections.get('todo:contract').text(contextWith(session, PARALLEL_DESCRIPTION)),
    plugin.TODO_PARALLEL_CONTRACT_TEXT,
  )
  assert.equal(h.warnings.length, 0)
})

test('unrecognized todo_write descriptions show todo:current list only, back off, and log D-DESC once per distinct description', async () => {
  const descriptionA = 'Record and update a task list A.'
  const descriptionB = 'Record and update a task list B.'
  const h = await mount({ parallelPolicy: 'parallel-safe' }, { description: descriptionA })
  const session = {}
  h.drive(session, { type: 'todo/write', data: { todos: [todo('a', 'in_progress')] } })
  for (let index = 0; index < 10; index++) h.drive(session, { type: 'step/start', data: {} })

  assert.equal(h.sections.get('todo:contract').text(contextWith(session, descriptionA)), '')
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, descriptionA)), '')
  const current = h.contexts.get('todo:current').text(contextWith(session, descriptionA))
  assert.match(current, /Current todo list/)
  assert.doesNotMatch(current, /Todo list stale/)
  assert.equal(h.warnings.filter(w => w.includes('unrecognized todo_write description') && w.includes(descriptionA)).length, 1)

  const attempt = await h.attempt(session, [todo('a', 'completed')], { description: descriptionA })
  assert.equal(attempt.decision.kind, 'allow')
  assert.equal(h.warnings.filter(w => w.includes(descriptionA)).length, 1)

  assert.equal(h.sections.get('todo:contract').text(contextWith(session, descriptionB)), '')
  assert.equal(h.warnings.filter(w => w.includes(descriptionB)).length, 1)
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

test('parallel-safe guard is opt-in and steers once for in_progress items whether fresh or stale', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe', guard: true, staleAfterSteps: 10 }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  await h.attempt(session, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  for (let index = 0; index < 3; index++) h.drive(session, { type: 'step/start', data: {} })
  const { agent, steered } = guardAgent(h, session)
  const handler = h.handlers.get('agent/turn-stopping')

  // Non-stale blocked/stopped in_progress item still triggers once.
  handler({ agent, turn: 1 })
  assert.equal(steered.length, 1)
  assert.doesNotMatch(steered[0].content[0].text, /stale for at least/)
  assert.match(steered[0].content[0].text, /return stopped or blocked items to pending/)
  assert.match(steered[0].content[0].text, /keep in_progress only for work still actively running in the background/)
  assert.match(steered[0].content[0].text, /several in_progress items are allowed in parallel/)
  assert.equal(steered[0].source.summary, 'todo list still has an in_progress item')
  handler({ agent, turn: 1 })
  assert.equal(steered.length, 1)

  // New turn resets guardFired; stale in_progress adds the stale boundary prefix.
  h.drive(session, { type: 'turn/start', data: { turn: 2 } })
  await h.attempt(session, [todo('a', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  for (let index = 0; index < 10; index++) h.drive(session, { type: 'step/start', data: {} })
  handler({ agent, turn: 2 })
  assert.equal(steered.length, 2)
  assert.match(steered[1].content[0].text, /stale for at least 10 steps/)
  assert.match(steered[1].content[0].text, /return stopped or blocked items to pending/)
  assert.equal(steered[1].source.summary, 'stale todo list still has an in_progress item')
  handler({ agent, turn: 2 })
  assert.equal(steered.length, 2)

  // Returning the blocked item to pending suppresses steer.
  h.drive(session, { type: 'turn/start', data: { turn: 3 } })
  await h.attempt(session, [todo('a', 'pending')], { description: PARALLEL_DESCRIPTION })
  handler({ agent, turn: 3 })
  assert.equal(steered.length, 2)
})

test('single-active policy overrides parallel description with one D-DESC conflict diagnostic and backs off when hidden/unavailable', async () => {
  const h = await mount({ parallelPolicy: 'single-active' }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, PARALLEL_DESCRIPTION)), plugin.TODO_CONTRACT_TEXT)
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, PARALLEL_DESCRIPTION)), plugin.TODO_CONTRACT_TEXT)
  assert.equal(h.warnings.filter(w => w.includes('overrides host parallel')).length, 1)

  const allowed = await h.attempt(session, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  assert.equal(allowed.decision.kind, 'allow')

  // Hidden tool must back off even in single-active mode.
  const hiddenCtx = { agent: { session }, scope: {}, toolStep: { declarations: [] } }
  assert.equal(h.sections.get('todo:contract').text(hiddenCtx), '')
  assert.equal(h.contexts.get('todo:current').text(hiddenCtx), '')

  // Unavailable tool must back off even in single-active mode.
  const unavailableCtx = { agent: { session }, scope: {} }
  assert.equal(h.sections.get('todo:contract').text(unavailableCtx), '')

  const h2 = await mount({ parallelPolicy: 'single-active', audit: true }, { description: PARALLEL_DESCRIPTION })
  const denied = await h2.attempt({}, [todo('a', 'in_progress'), todo('b', 'in_progress')], { description: PARALLEL_DESCRIPTION })
  assert.equal(denied.decision.kind, 'deny')
  assert.ok(denied.decision.reason.includes(plugin.AUDIT_CODES.H3))
  assert.equal(h2.warnings.filter(w => w.includes('overrides host parallel')).length, 1)
})

test('off policy leaves only todo:current list display, disables gate/guard, and emits zero diagnostics', async () => {
  const h = await mount({ parallelPolicy: 'off' }, { description: SINGLE_ACTIVE_DESCRIPTION })
  const session = {}
  assert.equal(h.sections.get('todo:contract').text(contextWith(session, SINGLE_ACTIVE_DESCRIPTION)), '')
  const allowed = await h.attempt(session, [todo('a', 'completed')], { description: SINGLE_ACTIVE_DESCRIPTION })
  assert.equal(allowed.decision.kind, 'allow')
  for (let index = 0; index < 10; index++) h.drive(session, { type: 'step/start', data: {} })
  const current = h.contexts.get('todo:current').text(contextWith(session))
  assert.match(current, /Current todo list/)
  assert.doesNotMatch(current, /Todo list stale/)
  const { agent, steered } = guardAgent(h, session)
  h.handlers.get('agent/turn-stopping')({ agent, turn: 1 })
  assert.equal(steered.length, 0)
  assert.equal(h.warnings.length, 0)
})

test('missing toolStep/definition backs off on contract and audit and records one D-TOOL diagnostic each', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe', audit: true }, { description: SINGLE_ACTIVE_DESCRIPTION })
  const session = {}
  assert.equal(h.sections.get('todo:contract').text({ scope: {} }), '')
  assert.equal(h.sections.get('todo:contract').text({ scope: {} }), '')
  assert.equal(h.warnings.filter(w => w.includes('todo_write unavailable (toolStep missing)')).length, 1)
  const allowed = await h.attempt(session, [todo('a', 'completed')], { definition: null, toolStep: null })
  assert.equal(allowed.decision.kind, 'allow')
  assert.equal(h.warnings.filter(w => w.includes('todo_write unavailable (exec.definition and toolStep missing)')).length, 1)
})

test('PTC system-prompt/assemble resolves tools:sdk, caches visibility for refreshContext and guard, and clears on tools/change', async () => {
  const sdkWithTodo = `interface ToolArgsMap {\n  /** ${PARALLEL_DESCRIPTION.trim()} */\n  todo_write: { todos: JsonValue[] };\n}`
  const sdkWithoutTodo = 'interface ToolArgsMap {\n  /** Read a file. */\n  read_file: { path: string };\n}'
  const ptcStep = { declarations: [{ name: 'run_code', description: 'run' }] }
  const h = await mount(
    { parallelPolicy: 'parallel-safe', staleAfterSteps: 1, guard: true },
    { tools: { get: () => undefined } },
  )
  const session = {}
  const { agent, steered } = guardAgent(h, session)
  h.drive(session, { type: 'todo/write', data: { todos: [todo('ptc item', 'in_progress')] } })
  h.drive(session, { type: 'step/start', data: {} })

  const assemble = h.handlers.get('system-prompt/assemble')
  const toolsChange = h.handlers.get('tools/change')
  const context = { agent, scope: agent, toolStep: ptcStep }

  // Step with todo_write in tools:sdk populates both sections and caches visibility.
  const contractSection = { name: 'todo:contract', order: 2401, text: '', interpolate: false }
  const currentContext = { name: 'todo:current', order: 101, text: '', interpolate: false }
  const assembly = {
    sections: [contractSection, { name: 'tools:sdk', order: 5000, text: sdkWithTodo, interpolate: false }],
    contexts: [currentContext],
    variables: {},
  }
  await assemble(assembly, context, async () => assembly)
  assert.equal(contractSection.text, plugin.TODO_PARALLEL_CONTRACT_TEXT)
  assert.match(currentContext.text, /Current todo list \(session state\): 0 completed, 1 in progress, 0 pending\./)
  assert.match(currentContext.text, /Todo list stale: todo_write has not been called for at least 1 steps\./)

  // refreshContext (no toolStep) reuses cached PTC visibility.
  const refreshed = h.contexts.get('todo:current').text({ agent })
  assert.match(refreshed, /Current todo list \(session state\)/)
  assert.match(refreshed, /Todo list stale/)

  // Guard uses cached PTC visibility.
  h.handlers.get('agent/turn-stopping')({ agent, turn: 1 })
  assert.equal(steered.length, 1)

  // tools/change invalidates cache, so fallback ctx.tools.get (undefined under PTC) returns ''.
  toolsChange()
  assert.equal(h.contexts.get('todo:current').text({ agent }), '')

  // Restricted PTC without todo_write in tools:sdk stays silent with zero warnings.
  const restrictedContract = { name: 'todo:contract', order: 2401, text: 'stale', interpolate: false }
  const restrictedCurrent = { name: 'todo:current', order: 101, text: '', interpolate: false }
  const restrictedAssembly = {
    sections: [restrictedContract, { name: 'tools:sdk', order: 5000, text: sdkWithoutTodo, interpolate: false }],
    contexts: [restrictedCurrent],
    variables: {},
  }
  await assemble(restrictedAssembly, context, async () => restrictedAssembly)
  assert.equal(restrictedContract.text, '')
  assert.equal(restrictedCurrent.text, '')
  assert.equal(h.warnings.length, 0)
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

test('parallel contract maps only H2/H4/H5 and carries legal {"todos":[...]} example', () => {
  assert.deepEqual(new Set(plugin.TODO_PARALLEL_CONTRACT_RULES.map(rule => rule.code)), new Set([
    plugin.AUDIT_CODES.H2,
    plugin.AUDIT_CODES.H4,
    plugin.AUDIT_CODES.H5,
  ]))
  const text = plugin.TODO_PARALLEL_CONTRACT_TEXT
  assert.match(text, /parallel work/)
  assert.match(text, /several items may be .in_progress. at once/i)
  assert.match(text, /only while those tasks are actively being worked on or verified/i)
  assert.match(text, /do not move a .pending. task to .in_progress. before you start it/i)
  assert.match(text, /one write may complete several items only when the same verification already proved them/i)
  assert.match(text, /do not keep verified items open just to batch them later/i)
  for (const rule of plugin.TODO_PARALLEL_CONTRACT_RULES) assert.ok(text.includes(rule.text), rule.text)
  for (const rule of plugin.TODO_CONTRACT_RULES) {
    if ([plugin.AUDIT_CODES.H1, plugin.AUDIT_CODES.H3].includes(rule.code)) assert.ok(!text.includes(rule.text), rule.text)
  }
  const line = text.split('\n').find(entry => entry.includes('Example `todo_write` argument:'))
  const example = JSON.parse(line.slice(line.indexOf('{')))
  assert.deepEqual(example, plugin.TODO_PARALLEL_CONTRACT_EXAMPLE)
  assert.equal(example.todos.filter(item => item.status === 'in_progress').length, 2)
  assert.equal(example.todos.filter(item => item.status === 'pending').length, 1)
  assert.equal(plugin.auditTodoWrite(null, example.todos, { parallel: true }).verdict, 'allow')
  assert.ok(!text.includes(JSON.stringify(plugin.TODO_CONTRACT_EXAMPLE)))
})

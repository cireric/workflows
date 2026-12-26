import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import { SINGLE_ACTIVE_DESCRIPTION, contextWith, toolStepWith } from './session-state-ledger.host.mjs'

async function mount(config, options = {}) {
  let definition
  let contextDef
  let sectionDef
  const states = new Map()
  const handlers = new Map()
  const warnings = []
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
      getSectionOrder: (name) => (name === 'TOOL_GOAL' ? 2400 : 0),
      context: (def) => { contextDef = def },
      section: (def) => { sectionDef = def },
    },
    on: (name, handler) => {
      handlers.set(name, handler)
      return () => {}
    },
    tools: options.tools,
  }
  await plugin.apply(ctx, config)
  return { definition, contextDef, sectionDef, states, handlers, warnings }
}

const todos = [
  { content: 'task a', status: 'in_progress' },
  { content: 'task b', status: 'pending' },
  { content: 'task c', status: 'pending' },
]

test('registers a todo:contract section guarded by todo_write visibility', async () => {
  const { sectionDef } = await mount({})
  assert.equal(sectionDef.name, 'todo:contract')
  assert.equal(sectionDef.order, 2401)
  assert.equal(sectionDef.interpolate, false)
  assert.equal(typeof sectionDef.text, 'function')

  const visible = { scope: {}, toolStep: toolStepWith(SINGLE_ACTIVE_DESCRIPTION) }
  const hidden = { scope: {}, toolStep: { declarations: [{ name: 'read_file', description: 'read' }] } }
  assert.equal(sectionDef.text(visible), plugin.TODO_CONTRACT_TEXT)
  assert.equal(sectionDef.text(hidden), '')
  assert.equal(sectionDef.text({ scope: {} }), '')
})

test('registers the todo:current dynamic context after working directory without required: true', async () => {
  const { contextDef } = await mount({})
  assert.equal(contextDef.name, 'todo:current')
  assert.equal(contextDef.order, 101)
  assert.notEqual(contextDef.required, true)
  assert.equal(contextDef.interpolate, false)
  assert.equal(typeof contextDef.text, 'function')
})

test('folds todo/write into a minimal state with a step counter and resets on turn/start', async () => {
  const { definition } = await mount({})
  const initial = definition.init()
  assert.deepEqual(initial, { todos: [], stepsSinceWrite: 0, guardFired: false, writeSeq: 0 })
  const written = definition.apply(initial, { type: 'todo/write', data: { todos } })
  assert.deepEqual(written.todos, todos)
  assert.equal(written.stepsSinceWrite, 0)
  assert.equal(written.writeSeq, 1)
  assert.equal(written.guardFired, false)
  const one = definition.apply(written, { type: 'step/start', data: {} })
  assert.equal(one.stepsSinceWrite, 1)
  const two = definition.apply(one, { type: 'step/start', data: {} })
  assert.equal(two.stepsSinceWrite, 2)
  assert.equal(definition.apply(two, { type: 'tool/result', data: {} }), two)
  assert.deepEqual(definition.apply(two, { type: 'turn/start', data: {} }), initial)
})

test('auditTodoWrite denies a batch-completing write and allows one-at-a-time completion', () => {
  const before = [
    { content: 'task a', status: 'in_progress' },
    { content: 'task b', status: 'pending' },
    { content: 'task c', status: 'pending' },
  ]
  const after = [
    { content: 'task a', status: 'completed' },
    { content: 'task b', status: 'completed' },
    { content: 'task c', status: 'completed' },
  ]
  const denied = plugin.auditTodoWrite(before, after)
  assert.equal(denied.verdict, 'deny')
  assert.equal(denied.code, plugin.AUDIT_CODES.H1)
  assert.equal(denied.details.newlyCompleted, 3)
  assert.equal(denied.details.completedFromPending, 2)

  // Normal one-at-a-time completion is not flagged.
  const allowed = plugin.auditTodoWrite(
    [{ content: 'task a', status: 'in_progress' }, { content: 'task b', status: 'pending' }],
    [{ content: 'task a', status: 'completed' }, { content: 'task b', status: 'in_progress' }],
  )
  assert.equal(allowed.verdict, 'allow')
  assert.equal(allowed.details.newlyCompleted, 1)
  assert.equal(allowed.details.completedFromPending, 0)
})

test('context text shows counts, the active task, and the full list', async () => {
  const { definition, contextDef, states } = await mount(
    { staleAfterSteps: 10 },
    { tools: { get: name => name === 'todo_write' ? { name, description: SINGLE_ACTIVE_DESCRIPTION } : undefined } },
  )
  const session = {}
  states.set(session, { ...definition.apply(null, { type: 'todo/write', data: { todos } }), stepsSinceWrite: 3 })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /Current todo list \(session state\): 0 completed, 1 in progress, 2 pending\./)
  assert.match(text, /in_progress: "task a"/)
  assert.match(text, /1\. \[in_progress\] "task a"/)
  assert.match(text, /2\. \[pending\] "task b"/)
  assert.doesNotMatch(text, /Todo list stale/)
})

test('stale text appears in the context at the threshold', async () => {
  const { contextDef, states } = await mount({ staleAfterSteps: 10 })
  const session = {}
  states.set(session, { todos, stepsSinceWrite: 10, guardFired: false, writeSeq: 0 })
  const text = contextDef.text(contextWith(session))
  assert.match(text, /Todo list stale: todo_write has not been called for at least 10 steps/)
  assert.match(text, /Call todo_write now/)
})

test('no in_progress with pending work says to set the next item', async () => {
  const { contextDef, states } = await mount({}, {
    tools: { get: name => name === 'todo_write' ? { name, description: SINGLE_ACTIVE_DESCRIPTION } : undefined },
  })
  const session = {}
  states.set(session, {
    todos: [
      { content: 'task a', status: 'completed' },
      { content: 'task b', status: 'pending' },
    ],
    stepsSinceWrite: 1,
    guardFired: false,
    writeSeq: 0,
  })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /No task is in_progress: call todo_write to set the next item in_progress\./)
})

test('empty state and no-agent assembly contribute no text', async () => {
  const { contextDef, states } = await mount({}, {
    tools: { get: name => name === 'todo_write' ? { name, description: SINGLE_ACTIVE_DESCRIPTION } : undefined },
  })
  assert.equal(contextDef.text({}), '')
  const session = {}
  states.set(session, null)
  assert.equal(contextDef.text({ agent: { session } }), '')
  states.set(session, { todos: [], stepsSinceWrite: 0, guardFired: false, writeSeq: 0 })
  assert.equal(contextDef.text({ agent: { session } }), '')
})

test('all-completed list shows counts but no stale nudge', async () => {
  const { contextDef, states } = await mount({ staleAfterSteps: 10 }, {
    tools: { get: name => name === 'todo_write' ? { name, description: SINGLE_ACTIVE_DESCRIPTION } : undefined },
  })
  const session = {}
  states.set(session, {
    todos: [{ content: 'task a', status: 'completed' }],
    stepsSinceWrite: 20,
    guardFired: false,
    writeSeq: 0,
  })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /1 completed, 0 in progress, 0 pending/)
  assert.doesNotMatch(text, /has not been called/)
})

test('todoGuardText names the in_progress item and is empty when nothing is active', () => {
  assert.match(plugin.todoGuardText({ todos }), /task a/)
  assert.match(plugin.todoGuardText({ todos }), /1 in_progress item/)
  assert.equal(plugin.todoGuardText({ todos: [{ content: 'task a', status: 'completed' }] }), '')
  assert.equal(plugin.todoGuardText(null), '')
})

test('turn-stopping steers once per turn when the list still has an in_progress item', async () => {
  const { definition, handlers, states } = await mount({ staleAfterSteps: 10, guard: true }, {
    tools: { get: name => name === 'todo_write' ? { name, description: SINGLE_ACTIVE_DESCRIPTION } : undefined },
  })
  const handler = handlers.get('agent/turn-stopping')
  assert.equal(typeof handler, 'function')
  const session = {}
  const steered = []
  const drive = event => states.set(session, definition.apply(states.get(session) ?? definition.init(), event))
  const agent = {
    session,
    steer: message => { steered.push(message); drive({ type: 'agent/inbox/spliced', data: { target: 'next-step', start: 0, inserted: [message] } }) },
  }

  drive({ type: 'todo/write', data: { todos } })
  handler({ agent, turn: 1 })
  assert.equal(steered.length, 1)
  assert.equal(steered[0].role, 'user')
  assert.equal(steered[0].source.kind, 'dsh-todo-context')
  assert.match(steered[0].content[0].text, /in_progress/)

  handler({ agent, turn: 1 })
  assert.equal(steered.length, 1)
  drive({ type: 'turn/start', data: { turn: 2 } })
  drive({ type: 'todo/write', data: { todos } })
  handler({ agent, turn: 2 })
  assert.equal(steered.length, 2)
})

test('turn-stopping logs D-REQ instead of silently swallowing errors', async () => {
  const { handlers, warnings, states } = await mount({ guard: true }, {
    tools: { get: name => name === 'todo_write' ? { name, description: SINGLE_ACTIVE_DESCRIPTION } : undefined },
  })
  const handler = handlers.get('agent/turn-stopping')
  const badAgent = {
    get session() { throw new Error('turn-stopping session boom') },
    steer: () => {},
  }
  handler({ agent: badAgent, turn: 1 })
  handler({ agent: badAgent, turn: 1 })
  assert.equal(warnings.filter(w => w.includes('internal error in agent/turn-stopping (turn-stopping session boom)')).length, 1)

  const session = {}
  states.set(session, { todos, stepsSinceWrite: 0, guardFired: false, writeSeq: 1 })
  const disposedAgent = {
    session,
    steer: () => { throw new Error('agent disposed') },
  }
  handler({ agent: disposedAgent, turn: 1 })
  handler({ agent: disposedAgent, turn: 1 })
  assert.equal(warnings.filter(w => w.includes('internal error in agent/turn-stopping:steer (agent disposed)')).length, 1)
})

test('turn-stopping does not steer unless guard is explicitly enabled', async () => {
  const { definition, handlers, states } = await mount({}, {
    tools: { get: name => name === 'todo_write' ? { name, description: SINGLE_ACTIVE_DESCRIPTION } : undefined },
  })
  const session = {}
  states.set(session, definition.apply(null, { type: 'todo/write', data: { todos } }))
  const steered = []
  handlers.get('agent/turn-stopping')({ agent: { session, steer: message => { steered.push(message) } } })
  assert.equal(steered.length, 0)
})

test('turn-stopping steers once when parallel description has non-stale in_progress, and stays silent for pending-only', async () => {
  const { definition, handlers, states } = await mount({ guard: true, staleAfterSteps: 10 }, {
    tools: { get: name => name === 'todo_write'
      ? { name, description: '... several only when work runs in parallel ...' }
      : undefined },
  })
  const session = {}
  const steered = []
  const drive = event => states.set(session, definition.apply(states.get(session) ?? definition.init(), event))
  const agent = {
    session,
    steer: message => {
      steered.push(message)
      drive({ type: 'agent/inbox/spliced', data: { target: 'next-step', start: 0, inserted: [message] } })
    },
  }
  drive({ type: 'todo/write', data: { todos } })
  handlers.get('agent/turn-stopping')({ agent, turn: 1 })
  assert.equal(steered.length, 1)
  assert.match(steered[0].content[0].text, /return stopped or blocked items to pending/)
  handlers.get('agent/turn-stopping')({ agent, turn: 1 })
  assert.equal(steered.length, 1)

  drive({ type: 'turn/start', data: { turn: 2 } })
  drive({ type: 'todo/write', data: { todos: [{ content: 'blocked item', status: 'pending' }] } })
  handlers.get('agent/turn-stopping')({ agent, turn: 2 })
  assert.equal(steered.length, 1)
})

test('turn-stopping does not steer when the list is complete or empty', async () => {
  const { handlers, states } = await mount({ guard: true }, {
    tools: { get: name => name === 'todo_write' ? { name, description: SINGLE_ACTIVE_DESCRIPTION } : undefined },
  })
  const handler = handlers.get('agent/turn-stopping')
  const session = {}
  const steered = []
  const agent = { session, steer: (message) => { steered.push(message) } }
  states.set(session, { todos: [{ content: 'task a', status: 'completed' }], stepsSinceWrite: 1, guardFired: false, writeSeq: 1 })
  handler({ agent, turn: 1 })
  states.set(session, null)
  handler({ agent, turn: 2 })
  assert.equal(steered.length, 0)
})

test('inspectTodoTool reads the exact toolStep declarations and reports hidden/unavailable accurately', () => {
  const definition = { name: 'todo_write', description: 'x' }
  assert.equal(plugin.inspectTodoTool({ toolStep: { declarations: [definition] }, scope: {} }).status, 'visible')
  assert.equal(plugin.inspectTodoTool({ toolStep: { declarations: [] }, scope: {} }).status, 'hidden')
  assert.equal(plugin.inspectTodoTool({}).status, 'unavailable')
  assert.equal(plugin.inspectTodoTool({ toolStep: { declarations: 'bad' } }).status, 'unavailable')
  assert.equal(plugin.inspectTodoTool({ toolStep: { get declarations() { throw new Error('no') } } }).status, 'unavailable')
})

test('inspectPtcSdkTodoTool parses top-level ToolArgsMap todo_write entries only', () => {
  const sdk = (body) => `\`\`\`ts\ntype JsonValue = null;\n\ninterface ToolArgsMap {\n${body}\n}\n\ninterface ToolOutputMap {}\n\`\`\``
  const parallelDoc = 'Record todos; several only when work runs in parallel.'
  assert.deepEqual(
    plugin.inspectPtcSdkTodoTool(sdk(`  /** ${parallelDoc} */\n  todo_write: { todos: JsonValue[] };`)),
    { status: 'visible', description: parallelDoc },
  )
  assert.deepEqual(
    plugin.inspectPtcSdkTodoTool(sdk('  /** While work remains, keep exactly one todo `in_progress`. */\n  todo_write: { todos: JsonValue[] };')),
    { status: 'visible', description: 'While work remains, keep exactly one todo `in_progress`.' },
  )
  assert.deepEqual(
    plugin.inspectPtcSdkTodoTool(sdk('  /** Contains escaped *\\/ comment closer. */\n  todo_write: { todos: JsonValue[] };')),
    { status: 'visible', description: 'Contains escaped */ comment closer.' },
  )
  assert.deepEqual(
    plugin.inspectPtcSdkTodoTool(sdk('  todo_write: { todos: JsonValue[] };')),
    { status: 'visible', description: '' },
  )
  assert.deepEqual(
    plugin.inspectPtcSdkTodoTool(sdk('  /** Read a file. */\n  read_file: {\n    /** Nested fake field. */\n    todo_write: string;\n  };')),
    { status: 'hidden' },
  )
  assert.deepEqual(plugin.inspectPtcSdkTodoTool(sdk('')), { status: 'hidden' })
  assert.deepEqual(plugin.inspectPtcSdkTodoTool(''), { status: 'hidden' })
  assert.equal(plugin.inspectPtcSdkTodoTool('not an sdk section').status, 'unavailable')
})

test('inspectExecutionTodoTool prefers exec.definition over toolStep and handles PTC shapes', () => {
  const todoDef = { name: 'todo_write', description: SINGLE_ACTIVE_DESCRIPTION }
  const ptcStep = { declarations: [{ name: 'run_code', description: 'run' }] }
  assert.equal(plugin.inspectExecutionTodoTool({ definition: todoDef, toolStep: ptcStep }).status, 'visible')
  assert.equal(plugin.inspectExecutionTodoTool({ toolStep: { declarations: [todoDef] } }).status, 'visible')
  assert.equal(plugin.inspectExecutionTodoTool({ toolStep: ptcStep }).status, 'hidden')
  assert.equal(plugin.inspectExecutionTodoTool({}).status, 'unavailable')
})

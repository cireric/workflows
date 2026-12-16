import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'

async function mount(config) {
  let definition
  let contextDef
  let sectionDef
  const states = new Map()
  const handlers = new Map()
  const ctx = {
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
  }
  await plugin.apply(ctx, config)
  return { definition, contextDef, sectionDef, states, handlers }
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

  const visible = { scope: {}, toolSet: { view: () => new Map([['todo_write', {}]]) } }
  const hidden = { scope: {}, toolSet: { view: () => new Map([['read_file', {}]]) } }
  assert.equal(sectionDef.text(visible), plugin.TODO_CONTRACT_TEXT)
  assert.equal(sectionDef.text(hidden), '')
  assert.equal(sectionDef.text({ scope: {} }), '')
})

test('the contract states the full todo discipline', () => {
  const text = plugin.TODO_CONTRACT_TEXT
  assert.match(text, /3–8 independently verifiable items/)
  assert.match(text, /exactly one item `in_progress`/)
  assert.match(text, /immediately call `todo_write`/)
  assert.match(text, /never batch-complete/)
  assert.match(text, /verification evidence/)
  assert.match(text, /Before the final answer/)
})

test('registers the todo:current dynamic context after working directory', async () => {
  const { contextDef } = await mount({})
  assert.equal(contextDef.name, 'todo:current')
  assert.equal(contextDef.order, 101)
  assert.equal(contextDef.required, true)
  assert.equal(contextDef.interpolate, false)
  assert.equal(typeof contextDef.text, 'function')
})

test('folds todo/write into a state with a step counter, resets on turn/start, audits the write', async () => {
  const { definition } = await mount({})
  const initial = definition.init()
  assert.equal(initial, null)
  const written = definition.apply(initial, { type: 'todo/write', data: { todos } })
  assert.deepEqual(written.todos, todos)
  assert.equal(written.stepsSinceWrite, 0)
  assert.deepEqual(written.lastWriteAudit, { newlyCompleted: 0, completedFromPending: 0 })
  const one = definition.apply(written, { type: 'step/start', data: {} })
  assert.equal(one.stepsSinceWrite, 1)
  const two = definition.apply(one, { type: 'step/start', data: {} })
  assert.equal(two.stepsSinceWrite, 2)
  assert.equal(definition.apply(two, { type: 'tool/result', data: {} }), two)
  assert.equal(definition.apply(two, { type: 'turn/start', data: {} }), null)
})

test('auditTodoWrite spots batch completion and pending-to-completed skips', () => {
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
  assert.deepEqual(plugin.auditTodoWrite(before, after), { newlyCompleted: 3, completedFromPending: 2 })
  // Normal one-at-a-time completion is not flagged.
  assert.deepEqual(plugin.auditTodoWrite(
    [{ content: 'task a', status: 'in_progress' }, { content: 'task b', status: 'pending' }],
    [{ content: 'task a', status: 'completed' }, { content: 'task b', status: 'in_progress' }],
  ), { newlyCompleted: 1, completedFromPending: 0 })
})

test('context text shows counts, the active task, and the full list', async () => {
  const { definition, contextDef, states } = await mount({ staleAfterSteps: 10 })
  const session = {}
  states.set(session, { ...definition.apply(null, { type: 'todo/write', data: { todos } }), stepsSinceWrite: 3 })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /Current todo list \(session state\): 0 completed, 1 in progress, 2 pending\./)
  assert.match(text, /in_progress: "task a"/)
  assert.match(text, /1\. \[in_progress\] "task a"/)
  assert.match(text, /2\. \[pending\] "task b"/)
  assert.doesNotMatch(text, /Todo list stale/)
})

test('stale reminder repeats in buckets (10 → 20 → 30) and stops after max', () => {
  assert.equal(plugin.staleReminderText(9), '')
  assert.match(plugin.staleReminderText(10), /at least 10 steps/)
  assert.equal(plugin.staleReminderText(19), plugin.staleReminderText(10))
  assert.match(plugin.staleReminderText(20), /at least 20 steps/)
  assert.match(plugin.staleReminderText(30), /at least 30 steps/)
  assert.equal(plugin.staleReminderText(999), plugin.staleReminderText(30))
})

test('stale text appears in the context at the threshold', async () => {
  const { contextDef, states } = await mount({ staleAfterSteps: 10 })
  const session = {}
  states.set(session, { todos, stepsSinceWrite: 10, lastWriteAudit: { newlyCompleted: 0, completedFromPending: 0 } })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /Todo list stale: todo_write has not been called for at least 10 steps/)
  assert.match(text, /Call todo_write now/)
})

test('a batch-completing write gets a hygiene note in the next context', async () => {
  const { definition } = await mount({})
  const first = definition.apply(null, { type: 'todo/write', data: { todos } })
  const batched = definition.apply(first, {
    type: 'todo/write',
    data: { todos: todos.map(item => ({ ...item, status: 'completed' })) },
  })
  const text = plugin.todoContextText(batched)
  assert.match(text, /The last todo_write marked 3 items completed in one write/)
  assert.match(text, /2 item\(s\) went from pending to completed without in_progress/)
  assert.match(text, /3\. \[completed\] "task c"/)
})

test('no in_progress with pending work says to set the next item', async () => {
  const { contextDef, states } = await mount({})
  const session = {}
  states.set(session, {
    todos: [
      { content: 'task a', status: 'completed' },
      { content: 'task b', status: 'pending' },
    ],
    stepsSinceWrite: 1,
    lastWriteAudit: { newlyCompleted: 1, completedFromPending: 0 },
  })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /No task is in_progress: call todo_write to set the next item in_progress\./)
})

test('empty state and no-agent assembly contribute no text', async () => {
  const { contextDef, states } = await mount({})
  assert.equal(contextDef.text({}), '')
  const session = {}
  states.set(session, null)
  assert.equal(contextDef.text({ agent: { session } }), '')
  states.set(session, { todos: [], stepsSinceWrite: 0, lastWriteAudit: null })
  assert.equal(contextDef.text({ agent: { session } }), '')
})

test('all-completed list shows counts but no stale nudge', async () => {
  const { contextDef, states } = await mount({ staleAfterSteps: 10 })
  const session = {}
  states.set(session, {
    todos: [{ content: 'task a', status: 'completed' }],
    stepsSinceWrite: 20,
    lastWriteAudit: { newlyCompleted: 1, completedFromPending: 0 },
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
  const { handlers, states } = await mount({ staleAfterSteps: 10 })
  const handler = handlers.get('agent/turn-stopping')
  assert.equal(typeof handler, 'function')
  const session = {}
  states.set(session, { todos, stepsSinceWrite: 1 })
  const steered = []
  const agent = { session, steer: (message) => { steered.push(message) } }

  handler({ agent, turn: 1 })
  assert.equal(steered.length, 1)
  assert.equal(steered[0].role, 'user')
  assert.equal(steered[0].source.kind, 'dsh-todo-context')
  assert.match(steered[0].content[0].text, /in_progress/)

  handler({ agent, turn: 1 })
  assert.equal(steered.length, 1)
  handler({ agent, turn: 2 })
  assert.equal(steered.length, 2)
})

test('turn-stopping does not steer when the list is complete or empty', async () => {
  const { handlers, states } = await mount({})
  const handler = handlers.get('agent/turn-stopping')
  const session = {}
  const steered = []
  const agent = { session, steer: (message) => { steered.push(message) } }
  states.set(session, { todos: [{ content: 'task a', status: 'completed' }], stepsSinceWrite: 1 })
  handler({ agent, turn: 1 })
  states.set(session, null)
  handler({ agent, turn: 2 })
  assert.equal(steered.length, 0)
})

test('todoToolVisible reads the exact step tool set and fails closed', () => {
  assert.equal(plugin.todoToolVisible({ toolSet: { view: () => new Map([['todo_write', {}]]) }, scope: {} }), true)
  assert.equal(plugin.todoToolVisible({ toolSet: { view: () => new Map() }, scope: {} }), false)
  assert.equal(plugin.todoToolVisible({}), false)
  assert.equal(plugin.todoToolVisible({ toolSet: { view: () => { throw new Error('no') } }, scope: {} }), false)
})

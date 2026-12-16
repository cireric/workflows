import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'

async function mount(config) {
  let definition
  let contextDef
  const states = new Map()
  const ctx = {
    sessionProjections: {
      register: async (def) => {
        definition = def
        return { stateOf: (session) => (states.has(session) ? states.get(session) : def.init()) }
      },
    },
    systemPrompt: {
      getContextOrder: () => 100,
      context: (def) => { contextDef = def },
    },
  }
  await plugin.apply(ctx, config)
  return { definition, contextDef, states }
}

const todos = [
  { content: 'task a', status: 'in_progress' },
  { content: 'task b', status: 'pending' },
  { content: 'task c', status: 'pending' },
]

test('registers the todo:current dynamic context after working directory', async () => {
  const { contextDef } = await mount({})
  assert.equal(contextDef.name, 'todo:current')
  assert.equal(contextDef.order, 101)
  assert.equal(contextDef.required, true)
  assert.equal(contextDef.interpolate, false)
  assert.equal(typeof contextDef.text, 'function')
})

test('folds todo/write into a state with a step counter, reset on turn/start', async () => {
  const { definition } = await mount({})
  const initial = definition.init()
  assert.equal(initial, null)
  const written = definition.apply(initial, { type: 'todo/write', data: { todos } })
  assert.deepEqual(written, { todos, stepsSinceWrite: 0 })
  const one = definition.apply(written, { type: 'step/start', data: {} })
  assert.equal(one.stepsSinceWrite, 1)
  const two = definition.apply(one, { type: 'step/start', data: {} })
  assert.equal(two.stepsSinceWrite, 2)
  assert.equal(definition.apply(two, { type: 'tool/result', data: {} }), two)
  assert.equal(definition.apply(two, { type: 'turn/start', data: {} }), null)
})

test('context text shows counts, the active task, and no stale line below the threshold', async () => {
  const { definition, contextDef, states } = await mount({ staleAfterSteps: 10 })
  const session = {}
  states.set(session, { todos, stepsSinceWrite: 3 })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /Current todo list \(session state\): 0 completed, 1 in progress, 2 pending\./)
  assert.match(text, /in_progress: "task a"/)
  assert.doesNotMatch(text, /has not been updated/)
})

test('stale reminder appears at the threshold and names the streak', async () => {
  const { contextDef, states } = await mount({ staleAfterSteps: 10 })
  const session = {}
  states.set(session, { todos, stepsSinceWrite: 10 })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /has not been updated for 10 steps/)
  assert.match(text, /call todo_write now/)
})

test('empty state and no-agent assembly contribute no text', async () => {
  const { contextDef, states } = await mount({})
  assert.equal(contextDef.text({}), '')
  const session = {}
  states.set(session, null)
  assert.equal(contextDef.text({ agent: { session } }), '')
})

test('all-completed list shows counts but no stale nudge', async () => {
  const { contextDef, states } = await mount({ staleAfterSteps: 10 })
  const session = {}
  states.set(session, {
    todos: [{ content: 'task a', status: 'completed' }],
    stepsSinceWrite: 20,
  })
  const text = contextDef.text({ agent: { session } })
  assert.match(text, /1 completed, 0 in progress, 0 pending/)
  assert.doesNotMatch(text, /has not been updated/)
})

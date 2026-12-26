import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import { PARALLEL_DESCRIPTION, SINGLE_ACTIVE_DESCRIPTION, mount, todo } from './session-state-ledger.host.mjs'

test('todo:current obeys host includeRuntimeContext (not required) and re-shows the numbered list, counts, in_progress and writeSeq', async () => {
  const h = await mount()
  const session = {}
  const def = h.contexts.get('todo:current')
  assert.notEqual(def.required, true)

  const first = await h.attempt(session, [
    todo('task a', 'in_progress'),
    todo('task b', 'pending'),
    todo('task c', 'pending'),
  ])
  assert.equal(first.decision.kind, 'allow')
  const text = def.text({ agent: { session } })
  assert.match(text, /Current todo list \(session state\): 0 completed, 1 in progress, 2 pending\./)
  assert.match(text, /in_progress: "task a"/)
  assert.match(text, /1\. \[in_progress\] "task a"/)
  assert.match(text, /2\. \[pending\] "task b"/)
  assert.match(text, /3\. \[pending\] "task c"/)
  assert.match(text, /writeSeq: 1/)
  assert.match(text, /no-op/i)

  await h.attempt(session, [
    todo('task a', 'completed'),
    todo('task b', 'in_progress'),
    todo('task c', 'pending'),
  ])
  const next = def.text({ agent: { session } })
  assert.match(next, /Current todo list \(session state\): 1 completed, 1 in progress, 1 pending\./)
  assert.match(next, /in_progress: "task b"/)
  assert.match(next, /writeSeq: 2/)
})

test('refresh path without toolStep falls back to ctx.tools.get without false D-TOOL warning and renders stale', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe', staleAfterSteps: 10 }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  h.drive(session, { type: 'todo/write', data: { todos: [todo('task a', 'in_progress'), todo('task b', 'pending')] } })
  for (let index = 0; index < 10; index++) h.drive(session, { type: 'step/start', data: {} })

  const text = h.contexts.get('todo:current').text({ agent: { session } })
  assert.match(text, /Current todo list/)
  assert.match(text, /Todo list stale: todo_write has not been called for at least 10 steps/)
  assert.match(text, /reconcile the list/)
  assert.equal(h.warnings.length, 0)
})

test('explicit toolStep or cached assembly hiding todo_write keeps todo:current empty even when ctx.tools.get has it', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe' }, { description: PARALLEL_DESCRIPTION })
  const session = {}
  const agent = { session }
  h.drive(session, { type: 'todo/write', data: { todos: [todo('task a', 'in_progress')] } })

  const text = h.contexts.get('todo:current').text({
    agent,
    scope: agent,
    toolStep: { declarations: [{ name: 'read_file', description: 'read' }] },
  })
  assert.equal(text, '')
  assert.equal(h.warnings.length, 0)

  const assemble = h.handlers.get('system-prompt/assemble')
  const assembly = { sections: [], contexts: [], variables: {} }
  await assemble(assembly, { agent, scope: agent, toolStep: { declarations: [{ name: 'read_file', description: 'read' }] } }, async () => assembly)
  assert.equal(h.contexts.get('todo:current').text({ agent }), '')
  assert.equal(h.warnings.length, 0)
})

test('hidden or unavailable tool returns empty todo:current text', async () => {
  const hiddenHost = await mount({ parallelPolicy: 'parallel-safe' }, { tools: { get: () => undefined } })
  const session = {}
  hiddenHost.drive(session, { type: 'todo/write', data: { todos: [todo('task a', 'in_progress')] } })
  assert.equal(hiddenHost.contexts.get('todo:current').text({ agent: { session } }), '')
  assert.equal(hiddenHost.warnings.length, 0)

  const brokenHost = await mount({ parallelPolicy: 'parallel-safe' }, { tools: { get: () => { throw new Error('boom') } } })
  brokenHost.drive(session, { type: 'todo/write', data: { todos: [todo('task a', 'in_progress')] } })
  assert.equal(brokenHost.contexts.get('todo:current').text({ agent: { session } }), '')
  assert.equal(brokenHost.warnings.filter(w => w.includes('boom')).length, 1)
})

test('todo:current internal exceptions are contained and logged once per reason (D-REQ)', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe' }, { description: SINGLE_ACTIVE_DESCRIPTION })
  const badSession = new Proxy({}, {
    get() { throw new Error('corrupt session proxy') },
  })
  const text1 = h.contexts.get('todo:current').text({ agent: { session: badSession } })
  const text2 = h.contexts.get('todo:current').text({ agent: { session: badSession } })
  assert.equal(text1, '')
  assert.equal(text2, '')
  assert.equal(h.warnings.filter(w => w.includes('internal error in todo:current')).length, 0)

  // Force an exception inside stateOf by passing a throwing agent getter
  const throwingAgent = {
    get session() { throw new Error('session getter exploded') },
  }
  assert.equal(h.contexts.get('todo:current').text({ agent: throwingAgent }), '')
  assert.equal(h.contexts.get('todo:current').text({ agent: throwingAgent }), '')
  assert.equal(h.warnings.filter(w => w.includes('internal error in todo:current (session getter exploded)')).length, 1)
})

test('a repeated identical write is allow-noop, resets stale and yields a different todo:current text', async () => {
  const h = await mount()
  const session = {}
  const list = [todo('task a', 'in_progress'), todo('task b', 'pending')]
  await h.attempt(session, list)
  const first = h.contexts.get('todo:current').text({ agent: { session } })
  for (let index = 0; index < 5; index++) h.drive(session, { type: 'step/start', data: {} })
  assert.equal(h.stateOf(session).stepsSinceWrite, 5)

  assert.equal(plugin.auditTodoWrite(h.stateOf(session).todos, list).verdict, 'allow-noop')
  const noop = await h.attempt(session, list)
  assert.equal(noop.decision.kind, 'allow')
  assert.equal(h.stateOf(session).stepsSinceWrite, 0)
  assert.equal(h.stateOf(session).writeSeq, 2)

  const second = h.contexts.get('todo:current').text({ agent: { session } })
  assert.notEqual(second, first)
  assert.match(second, /writeSeq: 2/)
  assert.match(second, /no-op/i)
})

test('todo:current single-lines, control-strips, quotes and truncates item content', async () => {
  const h = await mount()
  const session = {}
  const multilineContent = 'first line\nsecond line\u2028third\u2029fourth\tevil\u0007'
  await h.attempt(session, [todo(multilineContent, 'pending')])

  const text = h.contexts.get('todo:current').text({ agent: { session } })
  const listLines = text.split('\n').filter(line => /^\d+\. \[/.test(line))
  assert.equal(listLines.length, 1)
  assert.equal(listLines[0], '1. [pending] "first line second line third fourthevil"')
  assert.ok(!text.includes('\u2028'))
  assert.ok(!text.includes('\u0007'))

  const long = 'x'.repeat(200)
  await h.attempt(session, [todo(long, 'pending')])
  const longText = h.contexts.get('todo:current').text({ agent: { session } })
  assert.ok(longText.includes('"' + 'x'.repeat(80) + '…"'))
  assert.ok(!longText.includes('x'.repeat(81)))
})

test('a denied write leaves todo:current byte-identical and does not leak the deny reason', async () => {
  const h = await mount()
  const session = {}
  await h.attempt(session, [todo('task a', 'in_progress'), todo('task b', 'pending')])
  const before = h.contexts.get('todo:current').text({ agent: { session } })

  const denied = await h.attempt(session, [todo('task a', 'completed'), todo('task b', 'completed')])
  assert.equal(denied.decision.kind, 'deny')
  assert.match(denied.decision.reason, /not applied/)
  assert.equal(h.contexts.get('todo:current').text({ agent: { session } }), before)
  assert.doesNotMatch(before, /denied|not applied/i)
})

test('after an accepted write with pending work and no active item the context prompts todo_write', async () => {
  const h = await mount()
  const session = {}
  await h.attempt(session, [todo('task a', 'in_progress'), todo('task b', 'pending')])
  await h.attempt(session, [todo('task a', 'completed'), todo('task b', 'pending')])
  const text = h.contexts.get('todo:current').text({ agent: { session } })
  assert.match(text, /No task is in_progress: call todo_write to set the next item in_progress\./)
})

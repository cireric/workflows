import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import { mount, todo } from './session-state-ledger.host.mjs'

test('todo:current is required and re-shows the numbered list, counts, in_progress and writeSeq after each accepted write', async () => {
  const h = await mount()
  const session = {}
  const def = h.contexts.get('todo:current')
  assert.equal(def.required, true)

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

test('stale text is suppressed for a parallel todo_write description under legacy auto policy', async () => {
  const h = await mount({ parallelPolicy: 'auto' })
  const session = {}
  h.drive(session, { type: 'todo/write', data: { todos: [todo('task a', 'in_progress'), todo('task b', 'pending')] } })
  for (let index = 0; index < 10; index++) h.drive(session, { type: 'step/start', data: {} })
  const context = h.contexts.get('todo:current')
  const withDescription = description => context.text({
    agent: { session },
    toolSet: { view: () => new Map([['todo_write', { name: 'todo_write', description }]]) },
  })
  assert.doesNotMatch(withDescription('... several only when work runs in parallel ...'), /Todo list stale/)
  assert.match(withDescription('... keep exactly one todo in_progress ...'), /Todo list stale/)
})

test('after an accepted write with pending work and no active item the context prompts todo_write', async () => {
  const h = await mount()
  const session = {}
  await h.attempt(session, [todo('task a', 'in_progress'), todo('task b', 'pending')])
  await h.attempt(session, [todo('task a', 'completed'), todo('task b', 'pending')])
  const text = h.contexts.get('todo:current').text({ agent: { session } })
  assert.match(text, /No task is in_progress: call todo_write to set the next item in_progress\./)
})

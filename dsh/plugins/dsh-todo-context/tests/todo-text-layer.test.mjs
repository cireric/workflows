import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as plugin from '../index.js'
import { TODO_DENY_TEXT } from '../deny-reason.js'
import { mount } from './session-state-ledger.host.mjs'

const todos = [
  { content: 'task a', status: 'in_progress' },
  { content: 'task b', status: 'pending' },
]

test('todo:contract states the single-step discipline and drops parallel wording', () => {
  const text = plugin.TODO_CONTRACT_TEXT
  assert.match(text, /at most one item[^.\n]*`in_progress`[^.\n]*at a time/i)
  assert.match(text, /at most one item[^.\n]*`completed`[^.\n]*per write/i)
  assert.match(text, /only an item that was `in_progress` may become `completed`/i)
  assert.match(text, /first write cannot contain `completed`/i)
  assert.match(text, /completed items are immutable/i)
  assert.match(text, /verification evidence/i)
  assert.match(text, /add new items as `pending` at any time/i)
  assert.match(text, /3–8[^.]*guidance/i)
  assert.match(text, /turn-scoped/i)
  assert.match(text, /new turn starts from an empty list/i)
  assert.doesNotMatch(text, /genuinely finished together/i)
  assert.doesNotMatch(text, /parallel/i)
})

test('the first-write denial points at the empty list a new turn starts with', () => {
  assert.match(TODO_DENY_TEXT[plugin.AUDIT_CODES.H5], /new turn starts from an empty list/i)
})

test('every machine-checkable contract rule maps to an audit code', () => {
  const codes = plugin.TODO_CONTRACT_RULES.map(rule => rule.code)
  assert.deepEqual(new Set(codes), new Set([
    plugin.AUDIT_CODES.H1,
    plugin.AUDIT_CODES.H2,
    plugin.AUDIT_CODES.H3,
    plugin.AUDIT_CODES.H4,
    plugin.AUDIT_CODES.H5,
  ]))
  for (const rule of plugin.TODO_CONTRACT_RULES) {
    assert.ok(plugin.TODO_CONTRACT_TEXT.includes(rule.text), rule.text)
  }
})

test('todo:contract carries a literal todo_write example that auditTodoWrite allows', () => {
  const line = plugin.TODO_CONTRACT_TEXT.split('\n').find(entry => entry.includes('"status"'))
  assert.ok(line)
  const example = JSON.parse(line.slice(line.indexOf('[')))
  assert.ok(Array.isArray(example) && example.length > 0)
  for (const item of example) assert.deepEqual(Object.keys(item).sort(), ['content', 'status'])
  assert.equal(plugin.auditTodoWrite(null, example).verdict, 'allow')
  assert.ok(plugin.TODO_CONTRACT_TEXT.includes(JSON.stringify(plugin.TODO_CONTRACT_EXAMPLE)))
})

test('stale reminders change at every boundary and never cap', () => {
  assert.equal(plugin.staleReminderText(9), '')
  const texts = [10, 20, 30, 40].map(steps => plugin.staleReminderText(steps))
  for (const [index, steps] of [10, 20, 30, 40].entries()) {
    assert.match(texts[index], new RegExp(`at least ${steps} steps`))
  }
  assert.equal(new Set(texts).size, 4)
  assert.notEqual(plugin.staleReminderText(999), texts[2])
  assert.match(plugin.staleReminderText(999), /at least 990 steps/)
  assert.match(plugin.staleReminderText(1000), /at least 1000 steps/)
  assert.equal(plugin.staleReminderText(19), texts[0])
  assert.match(plugin.staleReminderText(35, 5), /at least 35 steps/)
})

test('stale text is rendered in todo:current at 40 steps and stops after a write', async () => {
  const h = await mount()
  const session = {}
  await h.attempt(session, todos)
  for (let index = 0; index < 40; index++) h.drive(session, { type: 'step/start', data: {} })
  const text = h.contexts.get('todo:current').text({ agent: { session } })
  assert.match(text, /at least 40 steps/)
  await h.attempt(session, todos)
  const fresh = h.contexts.get('todo:current').text({ agent: { session } })
  assert.doesNotMatch(fresh, /Todo list stale/)
})

test('no extra steer hook exists for stale reminders', async () => {
  const h = await mount()
  assert.deepEqual([...h.handlers.keys()].sort(), ['agent/turn-stopping', 'tools/pre-execute'])
})

test('the turn-stopping guard uses single-step wording only', () => {
  const text = plugin.todoGuardText({ todos })
  assert.ok(text.includes('only that one completed'))
  assert.ok(text.includes('Do NOT mark multiple items completed'))
  assert.doesNotMatch(text, /mark finished items completed/i)
  assert.match(text, /set the next item in_progress/)
  assert.match(text, /leave it in_progress/)
  assert.match(text, /return it to pending/)
})

test('write-hygiene text is gone from the module and from todo:current', () => {
  assert.equal('todoHygieneText' in plugin, false)
  const state = {
    todos,
    stepsSinceWrite: 0,
    writeSeq: 1,
    lastWriteAudit: {
      newlyCompleted: 2,
      completedFromPending: 1,
      violations: [{ code: 'H1_NEWLY_COMPLETED', count: 2, contents: ['task a', 'task b'] }],
    },
  }
  const text = plugin.todoContextText(state)
  assert.doesNotMatch(text, /The last todo_write marked/)
  assert.doesNotMatch(text, /completed in one write/i)
})

test('todo:contract is omitted for the parallel todo_write description instead of throwing', async () => {
  const h = await mount()
  const section = h.sections.get('todo:contract')
  const contextFor = description => ({
    scope: {},
    toolSet: { view: () => new Map([['todo_write', { name: 'todo_write', description }]]) },
  })
  const parallel = 'While work remains, keep the todos being worked on `in_progress`, several only when work runs in parallel. '
  assert.equal(section.text(contextFor(parallel)), '')
  const single = 'While work remains, keep exactly one todo `in_progress`. '
  assert.equal(section.text(contextFor(single)), plugin.TODO_CONTRACT_TEXT)
  assert.equal(plugin.isParallelDescription(parallel), true)
  assert.equal(plugin.isParallelDescription(single), false)
})

test('isParallelTodoExecution reads the step toolSet with the exact agent scope', () => {
  const agent = {}
  const parallel = { name: 'todo_write', description: '... several ...' }
  assert.equal(plugin.isParallelTodoExecution({
    agent,
    toolSet: { view: scope => scope === agent ? new Map([['todo_write', parallel]]) : new Map() },
  }), true)
  assert.equal(plugin.isParallelTodoExecution({
    agent,
    toolSet: { view: () => new Map([['todo_write', { description: 'exactly one' }]]) },
  }), false)
  assert.equal(plugin.isParallelTodoExecution({ agent }), false)
  assert.equal(plugin.isParallelTodoExecution({ agent, toolSet: { view: () => { throw new Error('no') } } }), false)
})

test('the deployment config sets dsh-tool-todo.allowParallelInProgress to false', async () => {
  const yaml = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(yaml, /^- id: tool-todo\n[\s\S]*?allowParallelInProgress: false/m)
  assert.match(yaml, /^- id: preset-standard\n[\s\S]*?allowParallelInProgress: false/m)
  assert.doesNotMatch(yaml, /allowParallelInProgress: true/)
  assert.doesNotMatch(yaml, /maxStaleReminders/)
})

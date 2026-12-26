import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'
import { TODO_DENY_TEXT } from '../deny-reason.js'
import {
  ADVISORY_RULES,
  AUDIT_RULES,
  formatTodoWriteInput,
} from '../rules.js'
import { contextWith, mount, toolStepWith } from './session-state-ledger.host.mjs'

const todos = [
  { content: 'task a', status: 'in_progress' },
  { content: 'task b', status: 'pending' },
]

test('todo:contract states the single-step discipline, plan-mode compatibility, and drops parallel wording', () => {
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
  assert.match(text, /plan mode/i)
  assert.match(text, /not host-enforced/i)
  assert.match(text, /not machine-checked/i)
  assert.doesNotMatch(text, /genuinely finished together/i)
  assert.doesNotMatch(text, /parallel/i)
})

test('the first-write denial points at the empty list a new turn starts with', () => {
  assert.match(TODO_DENY_TEXT[plugin.AUDIT_CODES.H5], /new turn starts from an empty list/i)
})

test('Appendix A rules table is the single source for priority, deny text, and both contracts', () => {
  assert.deepEqual(AUDIT_RULES.map(rule => rule.code), plugin.AUDIT_PRIORITY)
  for (const rule of AUDIT_RULES) {
    assert.equal(TODO_DENY_TEXT[rule.code], rule.denyText, rule.code)
    if (rule.contractText !== null) {
      if (rule.strategies.includes('single-active')) {
        assert.ok(plugin.TODO_CONTRACT_TEXT.includes(rule.contractText), `single-active missing ${rule.code}`)
      } else {
        assert.ok(!plugin.TODO_CONTRACT_TEXT.includes(rule.contractText), `single-active leaked ${rule.code}`)
      }
      if (rule.strategies.includes('parallel-safe')) {
        assert.ok(plugin.TODO_PARALLEL_CONTRACT_TEXT.includes(rule.contractText), `parallel-safe missing ${rule.code}`)
      } else {
        assert.ok(!plugin.TODO_PARALLEL_CONTRACT_TEXT.includes(rule.contractText), `parallel-safe leaked ${rule.code}`)
      }
    }
  }

  for (const advisory of ADVISORY_RULES) {
    if (advisory.singleActive !== null) {
      assert.ok(plugin.TODO_CONTRACT_TEXT.includes(advisory.singleActive), `single-active missing ${advisory.id}`)
    }
    if (advisory.parallelSafe !== null) {
      assert.ok(plugin.TODO_PARALLEL_CONTRACT_TEXT.includes(advisory.parallelSafe), `parallel-safe missing ${advisory.id}`)
    }
    if (advisory.singleActive !== advisory.parallelSafe) {
      if (advisory.singleActive !== null) {
        assert.ok(!plugin.TODO_PARALLEL_CONTRACT_TEXT.includes(advisory.singleActive), `parallel-safe leaked ${advisory.id}`)
      }
      if (advisory.parallelSafe !== null) {
        assert.ok(!plugin.TODO_CONTRACT_TEXT.includes(advisory.parallelSafe), `single-active leaked ${advisory.id}`)
      }
    }
  }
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

test('both contracts carry a literal {"todos":[...]} argument example that auditTodoWrite allows', () => {
  const singleLine = plugin.TODO_CONTRACT_TEXT.split('\n').find(entry => entry.includes('Example `todo_write` argument:'))
  assert.ok(singleLine)
  const singleExample = JSON.parse(singleLine.slice(singleLine.indexOf('{')))
  assert.deepEqual(Object.keys(singleExample), ['todos'])
  assert.deepEqual(singleExample, plugin.TODO_CONTRACT_EXAMPLE)
  assert.ok(Array.isArray(singleExample.todos) && singleExample.todos.length > 0)
  for (const item of singleExample.todos) assert.deepEqual(Object.keys(item).sort(), ['content', 'status'])
  assert.equal(plugin.auditTodoWrite(null, singleExample.todos).verdict, 'allow')
  assert.ok(plugin.TODO_CONTRACT_TEXT.includes(formatTodoWriteInput(plugin.TODO_CONTRACT_EXAMPLE.todos)))

  const parallelLine = plugin.TODO_PARALLEL_CONTRACT_TEXT.split('\n').find(entry => entry.includes('Example `todo_write` argument:'))
  assert.ok(parallelLine)
  const parallelExample = JSON.parse(parallelLine.slice(parallelLine.indexOf('{')))
  assert.deepEqual(Object.keys(parallelExample), ['todos'])
  assert.deepEqual(parallelExample, plugin.TODO_PARALLEL_CONTRACT_EXAMPLE)
  assert.equal(plugin.auditTodoWrite(null, parallelExample.todos, { parallel: true }).verdict, 'allow')
  assert.ok(plugin.TODO_PARALLEL_CONTRACT_TEXT.includes(formatTodoWriteInput(plugin.TODO_PARALLEL_CONTRACT_EXAMPLE.todos)))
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
  const text = h.contexts.get('todo:current').text(contextWith(session))
  assert.match(text, /at least 40 steps/)
  await h.attempt(session, todos)
  const fresh = h.contexts.get('todo:current').text(contextWith(session))
  assert.doesNotMatch(fresh, /Todo list stale/)
})

test('no extra steer hook exists for stale reminders', async () => {
  const h = await mount()
  assert.deepEqual([...h.handlers.keys()].sort(), ['agent/turn-stopping', 'system-prompt/assemble', 'tools/change', 'tools/pre-execute'])
})

test('both contracts distinguish active work from returning blocked items to pending before turn end', () => {
  const unverifiedClause = 'while still working on it, keep it `in_progress`, and if blocked or stopping for the turn without verification, return it to `pending` and state what is missing.'
  assert.ok(plugin.TODO_CONTRACT_TEXT.includes(unverifiedClause))
  assert.ok(plugin.TODO_PARALLEL_CONTRACT_TEXT.includes(unverifiedClause))
  assert.ok(plugin.TODO_CONTRACT_TEXT.includes('return any blocked or unfinished item to `pending` and name every `pending` item you did not finish.'))
  assert.ok(plugin.TODO_PARALLEL_CONTRACT_TEXT.includes('unless a background task or subagent is still actively running, no item may remain `in_progress`; return any stopped or blocked item to `pending`'))
})

test('the turn-stopping guard uses single-step wording only and quotes item content safely', () => {
  const text = plugin.todoGuardText({ todos: [{ content: 'task\na\u0007', status: 'in_progress' }] })
  assert.ok(text.includes('only that one completed'))
  assert.ok(text.includes('Do NOT mark multiple items completed'))
  assert.doesNotMatch(text, /mark finished items completed/i)
  assert.doesNotMatch(text, /leave it in_progress/i)
  assert.match(text, /set the next item in_progress/)
  assert.match(text, /return it to pending/)
  assert.match(text, /Do not end the turn with an in_progress todo\./)
  assert.ok(text.includes('"task a"'))
  assert.ok(!text.includes('\u0007'))
})

test('write-hygiene text is gone from the module and from todo:current', () => {
  assert.equal('todoHygieneText' in plugin, false)
  const state = {
    todos,
    stepsSinceWrite: 0,
    writeSeq: 1,
  }
  const text = plugin.todoContextText(state)
  assert.doesNotMatch(text, /The last todo_write marked/)
  assert.doesNotMatch(text, /completed in one write/i)
})

test('todo:contract respects visible description classification under default parallel-safe policy', async () => {
  const h = await mount({ parallelPolicy: 'parallel-safe' })
  const section = h.sections.get('todo:contract')
  const parallel = 'While work remains, keep the todos being worked on `in_progress`, several only when work runs in parallel. '
  const single = 'While work remains, keep exactly one todo `in_progress`. '
  assert.equal(section.text({ scope: {}, toolStep: toolStepWith(parallel) }), plugin.TODO_PARALLEL_CONTRACT_TEXT)
  assert.equal(section.text({ scope: {}, toolStep: toolStepWith(single) }), plugin.TODO_CONTRACT_TEXT)
  assert.equal(plugin.classifyTodoDescription(parallel), 'parallel')
  assert.equal(plugin.classifyTodoDescription(single), 'single-active')
  assert.equal(plugin.classifyTodoDescription('ambiguous wording'), 'unknown')
})

test('dead exports from v0.4.0 are removed', () => {
  assert.equal('todoToolDefinition' in plugin, false)
  assert.equal('isParallelDescription' in plugin, false)
  assert.equal('isParallelTodoExecution' in plugin, false)
})

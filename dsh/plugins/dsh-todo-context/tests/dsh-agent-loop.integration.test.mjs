import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as TodoContext from '../index.js'

function locateDshRoot(env = process.env, home = homedir()) {
  const candidates = [
    env.DSH_HARNESS_ROOT,
    env.DSH_HOME === undefined ? undefined : path.join(env.DSH_HOME, 'dsh-harness'),
    path.join(home, '.dsh', 'dsh-harness'),
  ].filter(Boolean)
  const required = [
    'vendor/cordis/lib/index.js',
    'packages/core/agent-loop/lib/index.js',
    'packages/core/session/lib/index.js',
    'packages/llm/llm/lib/index.js',
    'packages/test-support/agent-loop-testkit/lib/index.js',
    'packages/todo/tool-todo/lib/index.js',
  ]
  return candidates.find(root => required.every(entry => existsSync(path.join(root, entry))))
}

const dshRoot = locateDshRoot()
const skip = dshRoot === undefined ? 'built DSH harness checkout unavailable' : false
let hostPromise

function loadHost() {
  if (hostPromise === undefined) {
    hostPromise = (async () => {
      const url = entry => pathToFileURL(path.join(dshRoot, entry)).href
      const [cordis, testkit, loop, llm, session, toolTodo] = await Promise.all([
        import(url('vendor/cordis/lib/index.js')),
        import(url('packages/test-support/agent-loop-testkit/lib/index.js')),
        import(url('packages/core/agent-loop/lib/index.js')),
        import(url('packages/llm/llm/lib/index.js')),
        import(url('packages/core/session/lib/index.js')),
        import(url('packages/todo/tool-todo/lib/index.js')),
      ])
      return {
        Context: cordis.Context,
        mountAgentLoopTestDependencies: testkit.mountAgentLoopTestDependencies,
        AgentLoop: loop.default,
        LlmAdapter: llm.LlmAdapter,
        ToolCallId: llm.ToolCallId,
        createUserMessage: llm.createUserMessage,
        SessionId: session.SessionId,
        ToolTodo: toolTodo,
      }
    })()
  }
  return hostPromise
}

function textResponse(text) {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    ...Array.from(text, char => ({ type: 'text-delta', index: 0, text: char })),
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: text.length } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

function toolCallResponse(host, rawCallId, name, args, text) {
  const callId = host.ToolCallId(rawCallId)
  const argumentsJson = JSON.stringify(args)
  const chunks = []
  let index = 0
  if (text !== undefined) {
    chunks.push(
      { type: 'block-start', index, blockType: 'text' },
      { type: 'text-delta', index, text },
      { type: 'block-end', index, block: { type: 'text', text } },
    )
    index += 1
  }
  chunks.push(
    { type: 'block-start', index, blockType: 'tool-call' },
    { type: 'tool-call-delta', index, id: callId, name, argumentsDelta: argumentsJson.slice(0, 5) },
    { type: 'tool-call-delta', index, id: callId, argumentsDelta: argumentsJson.slice(5) },
    { type: 'block-end', index, block: { type: 'tool-call', id: callId, name, arguments: argumentsJson } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  )
  return chunks
}

function createAdapter(host, script) {
  return new (class ScriptedAdapter extends host.LlmAdapter {
    constructor() {
      super()
      this.script = script
      this.requests = []
    }

    resolveModel(provider, model) {
      return Promise.resolve({ provider, id: model, name: model })
    }

    async *stream(options) {
      this.requests.push(options)
      const chunks = this.script.shift()
      if (chunks === undefined) throw new Error('ScriptedAdapter: script exhausted')
      for (const chunk of chunks) yield chunk
    }
  })()
}

function contentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(block => typeof block?.text === 'string' ? block.text : '').join('')
}

function requestText(request) {
  return (request?.messages ?? []).map(message => contentText(message.content)).join('\n')
}

async function mountLoop({ allowParallel, config, script, id, withTodo = true }) {
  const host = await loadHost()
  const adapter = createAdapter(host, script)
  const ctx = new host.Context()
  await host.mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(host.AgentLoop, { agents: [] })
  if (withTodo) await ctx.plugin(host.ToolTodo, { allowParallelInProgress: allowParallel })
  await ctx.plugin(TodoContext, config)
  ctx.llm.registerAdapter(['mock'], adapter)
  const agent = await ctx.agentLoop.create(host.SessionId(id), { provider: 'mock', model: 'mock' })
  return { host, ctx, agent, adapter }
}

async function runTurn(host, ctx, agent) {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      dispose()
      reject(new Error('agent did not become idle'))
    }, 15_000)
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        clearTimeout(timer)
        dispose()
        resolve()
      }
    })
    agent.followup(host.createUserMessage({
      content: [{ type: 'text', text: 'work through the task list' }],
      source: { kind: 'user' },
    }))
  })
}

function todoToolDescription(ctx) {
  return ctx.tools.schemas().find(schema => schema.name === 'todo_write')?.description ?? ''
}

test('real DSH AgentLoop uses the host parallel clause, injects the parallel contract, and accepts batch completion', { skip }, async () => {
  const host = await loadHost()
  const firstTodos = [
    { content: 'task a', status: 'in_progress' },
    { content: 'task b', status: 'in_progress' },
    { content: 'task c', status: 'pending' },
  ]
  const secondTodos = [
    { content: 'task a', status: 'completed' },
    { content: 'task b', status: 'completed' },
    { content: 'task c', status: 'in_progress' },
  ]
  const { ctx, agent, adapter } = await mountLoop({
    allowParallel: true,
    config: { parallelPolicy: 'parallel-safe', audit: false, guard: false },
    id: 'it-todo-context-parallel',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', { todos: firstTodos }, 'Recording the plan.'),
      toolCallResponse(host, 'call-2', 'todo_write', { todos: secondTodos }, 'Closing verified work.'),
      textResponse('Done.'),
    ],
  })
  try {
    assert.equal(TodoContext.classifyTodoDescription(todoToolDescription(ctx)), 'parallel')
    await runTurn(host, ctx, agent)

    assert.equal(adapter.requests.length, 3)
    const firstPrompt = requestText(adapter.requests[0])
    assert.ok(firstPrompt.includes(TodoContext.TODO_PARALLEL_CONTRACT_TEXT))
    assert.ok(!firstPrompt.includes(TodoContext.TODO_CONTRACT_TEXT))
    assert.ok(JSON.stringify(adapter.requests[0].tools).includes('several only when work runs in parallel'))

    const secondPrompt = requestText(adapter.requests[1])
    assert.match(secondPrompt, /Current todo list \(session state\): 0 completed, 2 in progress, 1 pending\./)
    assert.match(secondPrompt, /writeSeq: 1/)

    const events = agent.session.snapshotEvents()
    const writes = events.filter(event => event.type === 'todo/write')
    assert.equal(writes.length, 2)
    assert.deepEqual(writes[0].data.todos, firstTodos)
    assert.deepEqual(writes[1].data.todos, secondTodos)
    assert.deepEqual(events.filter(event => event.type === 'tool/result').map(event => event.data.message.isError), [false, false])
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop with allowParallelInProgress false selects the single-active contract', { skip }, async () => {
  const host = await loadHost()
  const todos = [
    { content: 'task a', status: 'in_progress' },
    { content: 'task b', status: 'pending' },
  ]
  const { ctx, agent, adapter } = await mountLoop({
    allowParallel: false,
    config: { parallelPolicy: 'parallel-safe', audit: false, guard: false },
    id: 'it-todo-context-single',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', { todos }),
      textResponse('Done.'),
    ],
  })
  try {
    assert.equal(TodoContext.classifyTodoDescription(todoToolDescription(ctx)), 'single-active')
    await runTurn(host, ctx, agent)

    const firstPrompt = requestText(adapter.requests[0])
    assert.ok(firstPrompt.includes(TodoContext.TODO_CONTRACT_TEXT))
    assert.ok(!firstPrompt.includes(TodoContext.TODO_PARALLEL_CONTRACT_TEXT))
    assert.ok(JSON.stringify(adapter.requests[0].tools).includes('keep exactly one todo \`in_progress\`'))
    assert.deepEqual(agent.session.snapshotEvents().filter(event => event.type === 'todo/write').at(-1).data.todos, todos)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop without todo_write (Minimal-like composition) gets no contract', { skip }, async () => {
  const host = await loadHost()
  const { ctx, agent, adapter } = await mountLoop({
    allowParallel: false,
    withTodo: false,
    config: { parallelPolicy: 'parallel-safe', audit: false, guard: false },
    id: 'it-todo-context-minimal',
    script: [textResponse('Done without todos.')],
  })
  try {
    await runTurn(host, ctx, agent)

    assert.equal(adapter.requests.length, 1)
    const firstPrompt = requestText(adapter.requests[0])
    assert.ok(!firstPrompt.includes(TodoContext.TODO_PARALLEL_CONTRACT_TEXT))
    assert.ok(!firstPrompt.includes(TodoContext.TODO_CONTRACT_TEXT))
    assert.ok(!JSON.stringify(adapter.requests[0].tools ?? []).includes('todo_write'))
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop enforces the opt-in audit gate before host tool execution', { skip }, async () => {
  const host = await loadHost()
  const { ctx, agent, adapter } = await mountLoop({
    allowParallel: true,
    config: { parallelPolicy: 'parallel-safe', audit: true, guard: false },
    id: 'it-todo-context-audit',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', {
        todos: [{ content: 'task a', status: 'pending' }],
      }),
      toolCallResponse(host, 'call-2', 'todo_write', {
        todos: [{ content: 'task a', status: 'completed' }],
      }),
      textResponse('Finished after the denied write.'),
    ],
  })
  try {
    await runTurn(host, ctx, agent)

    assert.equal(adapter.requests.length, 3)
    const events = agent.session.snapshotEvents()
    const writes = events.filter(event => event.type === 'todo/write')
    assert.equal(writes.length, 1)
    assert.deepEqual(writes[0].data.todos, [{ content: 'task a', status: 'pending' }])
    const results = events.filter(event => event.type === 'tool/result')
    assert.equal(results.length, 2)
    assert.equal(results[0].data.message.isError, false)
    assert.equal(results[1].data.message.isError, true)
    const denial = JSON.stringify(results[1])
    assert.match(denial, /todo_write denied/)
    assert.match(denial, /H2_COMPLETED_FROM_PENDING/)
  } finally {
    await ctx.fiber.dispose()
  }
})

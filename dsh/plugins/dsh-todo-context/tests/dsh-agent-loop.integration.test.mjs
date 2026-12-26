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
    'packages/core/tools/lib/index.js',
    'packages/llm/llm/lib/index.js',
    'packages/test-support/agent-loop-testkit/lib/index.js',
    'packages/todo/tool-todo/lib/index.js',
  ]
  return candidates.find(root => required.every(entry => existsSync(path.join(root, entry))))
}

const dshRoot = locateDshRoot()
const skip = dshRoot === undefined ? 'built DSH harness checkout unavailable' : false
const ptcAvailable = dshRoot !== undefined
  && existsSync(path.join(dshRoot, 'packages/ptc-runtime/ptc-runtime/lib/index.js'))
  && existsSync(path.join(dshRoot, 'packages/core/tool-registry-ptc/lib/index.js'))
const ptcSkip = ptcAvailable ? false : 'built DSH PTC packages unavailable'

let hostPromise

function loadHost() {
  if (hostPromise === undefined) {
    hostPromise = (async () => {
      const url = entry => pathToFileURL(path.join(dshRoot, entry)).href
      const [
        cordis, testkit, loop, llm, session, sessionStore,
        sessionProjection, systemPrompt, tools, nativeRegistry, toolTodo,
      ] = await Promise.all([
        import(url('vendor/cordis/lib/index.js')),
        import(url('packages/test-support/agent-loop-testkit/lib/index.js')),
        import(url('packages/core/agent-loop/lib/index.js')),
        import(url('packages/llm/llm/lib/index.js')),
        import(url('packages/core/session/lib/index.js')),
        import(url('packages/core/session-store/lib/index.js')),
        import(url('packages/session/session-projection/lib/index.js')),
        import(url('packages/core/system-prompt/lib/index.js')),
        import(url('packages/core/tools/lib/index.js')),
        import(url('packages/core/tool-registry-native/lib/index.js')),
        import(url('packages/todo/tool-todo/lib/index.js')),
      ])
      return {
        Context: cordis.Context,
        mountAgentLoopTestDependencies: testkit.mountAgentLoopTestDependencies,
        MemorySessionDataService: testkit.MemorySessionDataService,
        restoreCheckpoint: testkit.restoreCheckpoint,
        AgentLoop: loop.default,
        LlmAdapter: llm.LlmAdapter,
        ToolCallId: llm.ToolCallId,
        createUserMessage: llm.createUserMessage,
        SessionId: session.SessionId,
        SessionStore: sessionStore.default,
        SessionProjectionRegistry: sessionProjection.default,
        SystemPrompt: systemPrompt.default,
        ToolRuntime: tools.default,
        NativeToolRegistry: nativeRegistry,
        defineTool: tools.defineTool,
        ToolTodo: toolTodo,
      }
    })()
  }
  return hostPromise
}

async function loadPtcRuntime() {
  const url = entry => pathToFileURL(path.join(dshRoot, entry)).href
  const [ptcRuntime, ptcRegistry] = await Promise.all([
    import(url('packages/ptc-runtime/ptc-runtime/lib/index.js')),
    import(url('packages/core/tool-registry-ptc/lib/index.js')),
  ])
  return { PtcRuntime: ptcRuntime.PtcRuntime, PtcToolRegistry: ptcRegistry }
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

function captureWarnings(ctx) {
  const warnings = []
  const original = ctx.logger.warn.bind(ctx.logger)
  ctx.logger.warn = (...args) => {
    warnings.push(args.map(String).join(' '))
    return original(...args)
  }
  return warnings
}

async function mountLoop({ allowParallel, config, script, id, withTodo = true, depsOptions = {}, setup } = {}) {
  const host = await loadHost()
  const adapter = createAdapter(host, script)
  const ctx = new host.Context()
  await host.mountAgentLoopTestDependencies(ctx, depsOptions)
  const warnings = captureWarnings(ctx)
  if (setup) await setup(ctx, host)
  await ctx.plugin(host.AgentLoop, { agents: [] })
  if (withTodo) await ctx.plugin(host.ToolTodo, { allowParallelInProgress: allowParallel })
  const todoFiber = await ctx.plugin(TodoContext, config)
  ctx.llm.registerAdapter(['mock'], adapter)
  const agent = await ctx.agentLoop.create(host.SessionId(id), { provider: 'mock', model: 'mock' })
  return { host, ctx, agent, adapter, warnings, todoFiber }
}

async function runTurn(host, ctx, agent, prompt = 'work through the task list') {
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
      content: [{ type: 'text', text: prompt }],
      source: { kind: 'user' },
    }))
  })
}

function todoToolDescription(ctx, agent) {
  return ctx.tools.get('todo_write', agent)?.description ?? ''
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
  const { ctx, agent, adapter, warnings } = await mountLoop({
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
    assert.equal(TodoContext.classifyTodoDescription(todoToolDescription(ctx, agent)), 'parallel')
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
    assert.equal(warnings.filter(w => w.includes('dsh-todo-context:')).length, 0)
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
  const { ctx, agent, adapter, warnings } = await mountLoop({
    allowParallel: false,
    config: { parallelPolicy: 'parallel-safe', audit: false, guard: false },
    id: 'it-todo-context-single',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', { todos }),
      textResponse('Done.'),
    ],
  })
  try {
    assert.equal(TodoContext.classifyTodoDescription(todoToolDescription(ctx, agent)), 'single-active')
    await runTurn(host, ctx, agent)

    const firstPrompt = requestText(adapter.requests[0])
    assert.ok(firstPrompt.includes(TodoContext.TODO_CONTRACT_TEXT))
    assert.ok(!firstPrompt.includes(TodoContext.TODO_PARALLEL_CONTRACT_TEXT))
    assert.ok(JSON.stringify(adapter.requests[0].tools).includes('keep exactly one todo `in_progress`'))
    assert.deepEqual(agent.session.snapshotEvents().filter(event => event.type === 'todo/write').at(-1).data.todos, todos)
    assert.equal(warnings.filter(w => w.includes('dsh-todo-context:')).length, 0)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop without todo_write (Minimal-like composition) gets no contract', { skip }, async () => {
  const host = await loadHost()
  const { ctx, agent, adapter, warnings } = await mountLoop({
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
    assert.equal(warnings.filter(w => w.includes('dsh-todo-context:')).length, 0)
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
    assert.match(denial, /Legal next write \(todo_write arguments\):/)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop refreshContext surfaces stale reminders at N and 2N steps, clears on write, with zero false diagnostics', { skip }, async () => {
  const host = await loadHost()
  const todos = [
    { content: 'task a', status: 'in_progress' },
    { content: 'task b', status: 'pending' },
  ]
  const { ctx, agent, adapter, warnings } = await mountLoop({
    allowParallel: true,
    config: { staleAfterSteps: 2, parallelPolicy: 'parallel-safe', audit: false, guard: false },
    id: 'it-todo-context-stale-refresh',
    setup: (ctx, host) => {
      ctx.tools.register(host.defineTool({
        name: 'ping',
        description: 'No-op probe tool.',
        parameters: {},
        output: {
          schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true } } },
          render: () => [{ type: 'text', text: 'pong' }],
        },
        execute: () => Promise.resolve({ ok: true }),
      }))
    },
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', { todos }),     // step 1: writeSeq=1, stepsSinceWrite=0
      toolCallResponse(host, 'call-2', 'ping', {}),                  // step 2: before request stepsSinceWrite=1
      toolCallResponse(host, 'call-3', 'ping', {}),                  // step 3: before request stepsSinceWrite=2 -> stale >= 2
      toolCallResponse(host, 'call-4', 'ping', {}),                  // step 4: stepsSinceWrite=3 -> stale >= 2
      toolCallResponse(host, 'call-5', 'ping', {}),                  // step 5: stepsSinceWrite=4 -> stale >= 4
      toolCallResponse(host, 'call-6', 'todo_write', { todos }),     // step 6: writeSeq=2, resets stale
      textResponse('Done.'),                                         // step 7: stale cleared
    ],
  })
  try {
    await runTurn(host, ctx, agent)

    assert.equal(adapter.requests.length, 7)
    // Note: request[i] is built at step i+1; step/start fires BEFORE refreshContext.
    assert.doesNotMatch(requestText(adapter.requests[1]), /Todo list stale/)
    assert.match(requestText(adapter.requests[2]), /Todo list stale: todo_write has not been called for at least 2 steps\./)
    assert.match(requestText(adapter.requests[4]), /Todo list stale: todo_write has not been called for at least 4 steps\./)
    // After the second todo_write (request[5]), request[6] shows a fresh snapshot without stale.
    const finalSnapshotMessages = adapter.requests[6].messages
      .filter(message => message.source?.kind === 'runtime-context')
    const latestSnapshot = contentText(finalSnapshotMessages.at(-1)?.content)
    assert.match(latestSnapshot, /writeSeq: 2/)
    assert.doesNotMatch(latestSnapshot, /Todo list stale/)
    assert.equal(warnings.filter(w => w.includes('dsh-todo-context:')).length, 0)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop omits todo:current when includeRuntimeContext is false', { skip }, async () => {
  const host = await loadHost()
  const { ctx, agent, adapter } = await mountLoop({
    allowParallel: true,
    depsOptions: { systemPrompt: { includeRuntimeContext: false } },
    config: { parallelPolicy: 'parallel-safe', audit: false, guard: false },
    id: 'it-todo-context-no-runtime',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', {
        todos: [{ content: 'task a', status: 'in_progress' }],
      }),
      textResponse('Done.'),
    ],
  })
  try {
    await runTurn(host, ctx, agent)
    assert.equal(adapter.requests.length, 2)
    assert.doesNotMatch(requestText(adapter.requests[1]), /Current todo list \(session state\)/)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop delivers single-active guard via agent/inbox/spliced at most once per turn and resets next turn', { skip }, async () => {
  const host = await loadHost()
  const { ctx, agent, adapter } = await mountLoop({
    allowParallel: false,
    config: { parallelPolicy: 'parallel-safe', audit: false, guard: true },
    id: 'it-todo-context-guard-single',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', {
        todos: [{ content: 'task a', status: 'in_progress' }],
      }),
      textResponse('Trying to finish with in_progress.'),
      textResponse('Ignoring the steer and finishing anyway.'),
    ],
  })
  try {
    await runTurn(host, ctx, agent)
    const splices = agent.session.snapshotEvents().filter(event => event.type === 'agent/inbox/spliced')
    const guardSplices = splices.filter(event =>
      (event.data?.inserted ?? []).some(message => message?.source?.kind === 'dsh-todo-context'),
    )
    assert.equal(guardSplices.length, 1)
    assert.equal(adapter.requests.length, 3)

    // Turn 2 resets guardFired and can steer again.
    adapter.script.push(
      toolCallResponse(host, 'call-2', 'todo_write', {
        todos: [{ content: 'task b', status: 'in_progress' }],
      }),
      textResponse('Turn 2 stop attempt.'),
      textResponse('Turn 2 done.'),
    )
    await runTurn(host, ctx, agent, 'turn 2')
    const allGuardSplices = agent.session.snapshotEvents()
      .filter(event => event.type === 'agent/inbox/spliced')
      .filter(event => (event.data?.inserted ?? []).some(message => message?.source?.kind === 'dsh-todo-context'))
    assert.equal(allGuardSplices.length, 2)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop parallel-safe guard steers once for non-stale blocked in_progress and includes stale prefix when stale', { skip }, async () => {
  const host = await loadHost()
  const { ctx, agent, adapter } = await mountLoop({
    allowParallel: true,
    config: { staleAfterSteps: 10, parallelPolicy: 'parallel-safe', audit: false, guard: true },
    id: 'it-todo-context-guard-parallel',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', {
        todos: [
          { content: 'build cli', status: 'completed' },
          { content: 'upload to internal-metrics.invalid', status: 'in_progress' },
        ],
      }),
      // step 2 starts -> stepsSinceWrite=1 (< 10, non-stale, reproducing session-fc7eb485)
      textResponse('Upload failed with DNS error; stopping with in_progress.'),
      textResponse('Done after steer.'),
    ],
  })
  try {
    await runTurn(host, ctx, agent)
    const guardSplices = agent.session.snapshotEvents()
      .filter(event => event.type === 'agent/inbox/spliced')
      .filter(event => (event.data?.inserted ?? []).some(message => message?.source?.kind === 'dsh-todo-context'))
    assert.equal(guardSplices.length, 1)
    const nonStaleText = guardSplices[0].data.inserted[0].content[0].text
    assert.doesNotMatch(nonStaleText, /stale for at least/)
    assert.match(nonStaleText, /return stopped or blocked items to pending/)
    assert.equal(adapter.requests.length, 3)

    // Verify stale prefix still appears when stepsSinceWrite >= staleAfterSteps.
    const staleHost = await mountLoop({
      allowParallel: true,
      config: { staleAfterSteps: 1, parallelPolicy: 'parallel-safe', audit: false, guard: true },
      id: 'it-todo-context-guard-parallel-stale',
      script: [
        toolCallResponse(host, 'call-2', 'todo_write', {
          todos: [{ content: 'task a', status: 'in_progress' }],
        }),
        textResponse('Ending while stale.'),
        textResponse('Done after steer.'),
      ],
    })
    try {
      await runTurn(host, staleHost.ctx, staleHost.agent)
      const staleSplices = staleHost.agent.session.snapshotEvents()
        .filter(event => event.type === 'agent/inbox/spliced')
        .filter(event => (event.data?.inserted ?? []).some(message => message?.source?.kind === 'dsh-todo-context'))
      assert.equal(staleSplices.length, 1)
      assert.match(staleSplices[0].data.inserted[0].content[0].text, /stale for at least 1 steps/)
      assert.match(staleSplices[0].data.inserted[0].content[0].text, /return stopped or blocked items to pending/)
      assert.equal(staleHost.adapter.requests.length, 3)
    } finally {
      await staleHost.ctx.fiber.dispose()
    }
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH AgentLoop restores stock todo_write behavior after unloading dsh-todo-context', { skip }, async () => {
  const host = await loadHost()
  const { ctx, agent, adapter, todoFiber } = await mountLoop({
    allowParallel: true,
    config: { parallelPolicy: 'parallel-safe', audit: true, guard: false },
    id: 'it-todo-context-unload',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', {
        todos: [{ content: 'task a', status: 'pending' }],
      }),
      toolCallResponse(host, 'call-2', 'todo_write', {
        todos: [{ content: 'task a', status: 'completed' }],
      }),
      textResponse('Denied while loaded.'),
    ],
  })
  try {
    await runTurn(host, ctx, agent)
    const loadedResults = agent.session.snapshotEvents().filter(event => event.type === 'tool/result')
    assert.equal(loadedResults[1].data.message.isError, true)

    await todoFiber.dispose()

    adapter.script.push(
      toolCallResponse(host, 'call-3', 'todo_write', {
        todos: [{ content: 'task a', status: 'completed' }],
      }),
      textResponse('Accepted after unload.'),
    )
    await runTurn(host, ctx, agent, 'after unload')

    const afterRequest = adapter.requests[3]
    const latestSystemMessage = afterRequest.messages
      .filter(message => message.role === 'system')
      .at(-1)
    const latestSystemText = contentText(latestSystemMessage?.content)
    // DSH incremental system prompt admission retains earlier system messages
    // until compaction and appends a retirement notice on section disposal.
    assert.match(latestSystemText, /The earlier instructions from todo:contract no longer apply\./)
    assert.ok(!latestSystemText.includes(TodoContext.TODO_PARALLEL_CONTRACT_TEXT))
    assert.ok(!latestSystemText.includes(TodoContext.TODO_CONTRACT_TEXT))
    const latestRuntime = afterRequest.messages
      .filter(message => message.source?.kind === 'runtime-context')
      .at(-1)
    assert.match(contentText(latestRuntime?.content), /Current runtime context: none\./)
    const allResults = agent.session.snapshotEvents().filter(event => event.type === 'tool/result')
    assert.equal(allResults.at(-1).data.message.isError, false)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH SessionProjectionRegistry drops corrupted same-version row and replays cleanly from seq 0', { skip }, async () => {
  const host = await loadHost()
  const accepted = [{ content: 'replayed task', status: 'in_progress' }]
  const { ctx, agent } = await mountLoop({
    allowParallel: true,
    config: { parallelPolicy: 'parallel-safe' },
    id: 'it-todo-context-hydrate-recovery',
    script: [
      toolCallResponse(host, 'call-1', 'todo_write', { todos: accepted }),
      textResponse('Done.'),
    ],
  })
  const replayCtx = new host.Context()
  try {
    await runTurn(host, ctx, agent)
    const events = agent.session.snapshotEvents()
    const corruptedCheckpoint = {
      todoContext: { ver: 5, seq: events.at(-1).seq, val: { bad: true } },
    }
    const replayWarnings = captureWarnings(replayCtx)
    await replayCtx.plugin(host.SessionStore)
    await replayCtx.plugin(host.MemorySessionDataService)
    await replayCtx.plugin(host.SessionProjectionRegistry)
    await replayCtx.plugin(host.SystemPrompt, {})
    await replayCtx.plugin(host.ToolRuntime)
    await replayCtx.plugin(host.NativeToolRegistry)
    await replayCtx.plugin(TodoContext, { parallelPolicy: 'parallel-safe' })

    const restored = host.restoreCheckpoint(replayCtx, corruptedCheckpoint, {
      header: agent.session.header,
      events,
      inheritedEventCount: agent.session.inheritedEventCount,
      eventState: 'snapshot',
    })
    assert.equal(replayWarnings.filter(w => w.includes('discarding corrupted cache row')).length, 1)
    assert.equal(restored.checkpoint.todoContext.ver, 5)
    assert.deepEqual(restored.checkpoint.todoContext.val.todos, accepted)
  } finally {
    await replayCtx.fiber.dispose()
    await ctx.fiber.dispose()
  }
})

test('real Cordis loader rejects removed parallelPolicy "auto" and unknown keys at plugin load', { skip }, async () => {
  const host = await loadHost()
  const ctx = new host.Context()
  await host.mountAgentLoopTestDependencies(ctx)
  try {
    await assert.rejects(
      async () => {
        const fiber = await ctx.plugin(TodoContext, { parallelPolicy: 'auto' })
        await fiber.ready?.()
      },
      /auto.*parallel-safe/is,
    )
    await assert.rejects(
      async () => {
        const fiber = await ctx.plugin(TodoContext, { audti: true })
        await fiber.ready?.()
      },
      /audti/,
    )
  } finally {
    await ctx.fiber.dispose()
  }
})

function createScriptedPtcRuntime(PtcRuntime) {
  return class ScriptedPtcRuntime extends PtcRuntime {
    constructor(ctx) {
      super(ctx)
      this.language = 'typescript'
      this.isolation = 'in-process-test'
      this.programs = []
    }

    resolve(request) {
      return { ...request, cwd: request.cwd ?? process.cwd(), timeoutMs: request.timeoutMs ?? 30_000 }
    }

    async run(spec) {
      const action = JSON.parse(spec.program)
      const toolNs = spec.bindings.find(ns => ns.global === 'tools')
      const todoWrite = toolNs?.functions?.todo_write
      if (typeof todoWrite !== 'function') {
        throw new Error('ScriptedPtcRuntime: todo_write binding missing')
      }
      this.programs.push(action)
      try {
        const value = await todoWrite({ todos: action.todos })
        return { output: [{ type: 'text', text: 'ok' }], value }
      } catch (error) {
        return { output: [], error: { kind: 'exception', message: error instanceof Error ? error.message : String(error) } }
      }
    }
  }
}

test('real DSH PTC registry injects contract, routes nested todo_write through pre-execute audit, and refreshes todo:current', { skip: ptcSkip }, async () => {
  const host = await loadHost()
  const { PtcRuntime } = await loadPtcRuntime()
  const ScriptedPtcRuntime = createScriptedPtcRuntime(PtcRuntime)

  const { ctx, agent, adapter, warnings } = await mountLoop({
    allowParallel: true,
    depsOptions: { tools: { mode: 'ptc' }, workingDirectory: true },
    config: { parallelPolicy: 'parallel-safe', audit: true, guard: false },
    id: 'it-todo-context-ptc',
    setup: async (ctx) => {
      await ctx.plugin(ScriptedPtcRuntime)
    },
    script: [
      toolCallResponse(host, 'ptc-1', 'run_code', {
        description: 'Add pending todo item',
        code: JSON.stringify({ todos: [{ content: 'ptc task', status: 'pending' }] }),
      }),
      toolCallResponse(host, 'ptc-2', 'run_code', {
        description: 'Attempt illegal pending to completed transition',
        code: JSON.stringify({ todos: [{ content: 'ptc task', status: 'completed' }] }),
      }),
      textResponse('Finished PTC check.'),
    ],
  })
  try {
    await runTurn(host, ctx, agent)
    assert.equal(adapter.requests.length, 3)
    const firstPrompt = requestText(adapter.requests[0])
    assert.ok(firstPrompt.includes(TodoContext.TODO_PARALLEL_CONTRACT_TEXT))
    assert.ok(!firstPrompt.includes(TodoContext.TODO_CONTRACT_TEXT))
    const secondPrompt = requestText(adapter.requests[1])
    assert.match(secondPrompt, /Current todo list \(session state\): 0 completed, 0 in progress, 1 pending\./)
    assert.match(secondPrompt, /writeSeq: 1/)
    const events = agent.session.snapshotEvents()
    const writes = events.filter(event => event.type === 'todo/write')
    assert.equal(writes.length, 1)
    assert.deepEqual(writes[0].data.todos, [{ content: 'ptc task', status: 'pending' }])
    const dispatches = events.filter(event => event.type === 'tool/ptc-dispatch')
    assert.equal(dispatches.length, 2)
    assert.equal(dispatches[0].data.isError, false)
    assert.equal(dispatches[1].data.isError, true)
    assert.match(JSON.stringify(dispatches[1]), /H2_COMPLETED_FROM_PENDING/)
    assert.equal(warnings.filter(w => w.includes('dsh-todo-context:')).length, 0)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('real DSH PTC registry supports stale refresh, guard steer, and respects tools.restrict({ deny })', { skip: ptcSkip }, async () => {
  const host = await loadHost()
  const { PtcRuntime } = await loadPtcRuntime()
  const ScriptedPtcRuntime = createScriptedPtcRuntime(PtcRuntime)

  const { ctx, agent, adapter, warnings } = await mountLoop({
    allowParallel: true,
    depsOptions: { tools: { mode: 'ptc' }, workingDirectory: true },
    config: { staleAfterSteps: 1, parallelPolicy: 'parallel-safe', audit: false, guard: true },
    id: 'it-todo-context-ptc-guard-stale',
    setup: async (ctx) => {
      await ctx.plugin(ScriptedPtcRuntime)
    },
    script: [
      toolCallResponse(host, 'ptc-1', 'run_code', {
        description: 'Start active ptc task',
        code: JSON.stringify({ todos: [{ content: 'ptc active', status: 'in_progress' }] }),
      }),
      textResponse('Stopping with active stale todo.'),
      textResponse('Done after steer.'),
    ],
  })
  try {
    await runTurn(host, ctx, agent)
    assert.equal(adapter.requests.length, 3)
    assert.ok(requestText(adapter.requests[0]).includes(TodoContext.TODO_PARALLEL_CONTRACT_TEXT))
    assert.match(requestText(adapter.requests[1]), /Todo list stale: todo_write has not been called for at least 1 steps\./)
    const guardSplices = agent.session.snapshotEvents()
      .filter(event => event.type === 'agent/inbox/spliced')
      .filter(event => (event.data?.inserted ?? []).some(message => message?.source?.kind === 'dsh-todo-context'))
    assert.equal(guardSplices.length, 1)
    assert.equal(warnings.filter(w => w.includes('dsh-todo-context:')).length, 0)
  } finally {
    await ctx.fiber.dispose()
  }

  const restricted = await mountLoop({
    allowParallel: true,
    depsOptions: { tools: { mode: 'ptc' }, workingDirectory: true },
    config: { parallelPolicy: 'parallel-safe', audit: false, guard: true },
    id: 'it-todo-context-ptc-restricted',
    setup: async (ctx) => {
      await ctx.plugin(ScriptedPtcRuntime)
    },
    script: [textResponse('No todo_write binding visible.')],
  })
  try {
    restricted.agent.ctx.tools.restrict({ deny: ['todo_write'] })
    await runTurn(host, restricted.ctx, restricted.agent)
    const prompt = requestText(restricted.adapter.requests[0])
    assert.ok(!prompt.includes(TodoContext.TODO_PARALLEL_CONTRACT_TEXT))
    assert.ok(!prompt.includes(TodoContext.TODO_CONTRACT_TEXT))
    assert.doesNotMatch(prompt, /Current todo list \(session state\)/)
    assert.equal(restricted.warnings.filter(w => w.includes('dsh-todo-context:')).length, 0)
  } finally {
    await restricted.ctx.fiber.dispose()
  }
})

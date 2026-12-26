/**
 * dsh-todo-context — the model-facing Todo workflow layer for DeepSeek Harness.
 *
 * Around the official todo_write tool this plugin provides:
 *  - `todo:contract`: a system-prompt section with the todo discipline derived
 *    from rules.js (Appendix A single source of truth).
 *  - `todo:current`: a runtime-context contribution that re-presents the
 *    current list after todo/write with incremented writeSeq on every accepted write.
 *  - a stale reminder whose wording follows the active discipline mode.
 *  - an opt-in tools/pre-execute audit gate (`audit: false` by default).
 *  - an opt-in agent/turn-stopping guard (`guard: false` by default).
 *
 * parallelPolicy: `parallel-safe` (default), `single-active` (explicit override), `off`.
 *
 * Extension points: ctx.sessionProjections.register, ctx.systemPrompt.section,
 * ctx.systemPrompt.context, ctx.on('system-prompt/assemble'),
 * ctx.on('tools/change'), ctx.on('tools/pre-execute'), ctx.on('agent/turn-stopping').
 */

import { randomUUID } from 'node:crypto'
import Schema from '@deepseek-ai/schemastery'
import { auditTodoWrite } from './audit.js'
import { quoteTodoContent, tallyOf, todoDenyReason } from './deny-reason.js'
import {
  ADVISORY_RULES,
  AUDIT_CODES,
  AUDIT_PRIORITY,
  AUDIT_RULES,
  TODO_CONTRACT_EXAMPLE,
  TODO_CONTRACT_RULES,
  TODO_CONTRACT_TEXT,
  TODO_DENY_TEXT,
  TODO_PARALLEL_CONTRACT_EXAMPLE,
  TODO_PARALLEL_CONTRACT_RULES,
  TODO_PARALLEL_CONTRACT_TEXT,
  buildTodoContractText,
} from './rules.js'
import { foldTodoContext, GUARD_SOURCE_KIND, initialTodoState, parseTodoState, TODO_STATE_VERSION } from './state.js'

/** @internal Test seam — not a public plugin API. */
export {
  ADVISORY_RULES,
  AUDIT_CODES,
  AUDIT_PRIORITY,
  AUDIT_RULES,
  TODO_CONTRACT_EXAMPLE,
  TODO_CONTRACT_RULES,
  TODO_CONTRACT_TEXT,
  TODO_DENY_TEXT,
  TODO_PARALLEL_CONTRACT_EXAMPLE,
  TODO_PARALLEL_CONTRACT_RULES,
  TODO_PARALLEL_CONTRACT_TEXT,
  auditTodoWrite,
  buildTodoContractText,
}

export const name = 'dsh-todo-context'
export const inject = ['systemPrompt', 'sessionProjections', 'tools']

const DEFAULT_STALE_AFTER_STEPS = 10
const TODO_TOOL_NAME = 'todo_write'
// Normalized host clauses; classification backs off on unknown or conflicting wording.
const SINGLE_ACTIVE_DESCRIPTION_CLAUSE = 'keep exactly one todo in_progress'
const PARALLEL_DESCRIPTION_CLAUSE = 'several only when work runs in parallel'
const PARALLEL_POLICIES = Object.freeze(['parallel-safe', 'single-active', 'off'])
const DEFAULT_PARALLEL_POLICY = 'parallel-safe'

const BaseConfig = Schema.object({
  staleAfterSteps: Schema.natural().min(1).default(DEFAULT_STALE_AFTER_STEPS),
  parallelPolicy: Schema.union([...PARALLEL_POLICIES]).default(DEFAULT_PARALLEL_POLICY),
  audit: Schema.boolean().default(false),
  guard: Schema.boolean().default(false),
})

const ALLOWED_CONFIG_KEYS = Object.freeze(Object.keys(BaseConfig.dict))
const ALLOWED_CONFIG_KEY_SET = new Set(ALLOWED_CONFIG_KEYS)

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertStrictConfigInput(raw) {
  if (raw === undefined || raw === null || !isPlainObject(raw)) return
  if (Object.hasOwn(raw, 'maxStaleReminders')) {
    throw new Schema.ValidationError(
      'dsh-todo-context: config key "maxStaleReminders" was removed in v0.3.0; stale reminders are now uncapped. '
      + `Remove the key and use "staleAfterSteps" (default ${DEFAULT_STALE_AFTER_STEPS}) to set the reminder interval.`,
      { path: ['maxStaleReminders'] },
    )
  }
  const unknown = Object.keys(raw).filter(key => !ALLOWED_CONFIG_KEY_SET.has(key))
  if (unknown.length > 0) {
    throw new Schema.ValidationError(
      `dsh-todo-context: unknown config key(s): ${unknown.map(key => JSON.stringify(key)).join(', ')}. `
      + `Allowed keys: ${ALLOWED_CONFIG_KEYS.join(', ')}.`,
      { path: [unknown[0]] },
    )
  }
  if (raw.parallelPolicy === 'auto') {
    throw new Schema.ValidationError(
      'dsh-todo-context: parallelPolicy "auto" was removed; use "parallel-safe" instead (allowed: parallel-safe, single-active, off).',
      { path: ['parallelPolicy'] },
    )
  }
}

/**
 * Loader schema with strict key/migration validation enforced BEFORE BaseConfig
 * runs, so Cordis's `~standard.validate` and direct `Config(raw)` calls both
 * reject removed keys, unknown/misspelled keys, and `parallelPolicy: "auto"`.
 */
export const Config = Object.assign(
  function Config(data, options) {
    assertStrictConfigInput(data)
    return BaseConfig(data, options)
  },
  {
    dict: BaseConfig.dict,
    type: BaseConfig.type,
    meta: BaseConfig.meta,
    toJSON: () => BaseConfig.toJSON(),
  },
)
Object.setPrototypeOf(Config, Schema.prototype)
Object.defineProperty(Config, '~standard', {
  configurable: true,
  enumerable: false,
  value: {
    version: 1,
    vendor: 'schemastery',
    validate(value) {
      try {
        assertStrictConfigInput(value)
      } catch (error) {
        if (Schema.ValidationError.is(error)) {
          return { issues: [{ message: error.message, path: error.options.path }] }
        }
        throw error
      }
      return BaseConfig['~standard'].validate(value)
    },
  },
})

/**
 * Step-count stale reminder. The text changes at every staleAfterSteps
 * boundary (10/20/30/40…, no cap), so an ignored reminder is a new runtime
 * context snapshot instead of disappearing after one step. The parallel-safe
 * wording is neutral about how many items are in_progress.
 * @internal Test seam — not a public plugin API.
 */
export function staleReminderText(stepsSinceWrite, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS, parallel = false) {
  if (!Number.isFinite(stepsSinceWrite) || stepsSinceWrite < staleAfterSteps) return ''
  const boundary = Math.floor(stepsSinceWrite / staleAfterSteps) * staleAfterSteps
  if (parallel) {
    return `Todo list stale: todo_write has not been called for at least ${boundary} steps. Call todo_write now to reconcile the list: mark verified items completed and update in_progress or pending items.`
  }
  return `Todo list stale: todo_write has not been called for at least ${boundary} steps. Call todo_write now: mark the verified item completed and set the next item in_progress.`
}

/**
 * Render the short context line; '' removes the contribution.
 * @internal Test seam — not a public plugin API.
 */
export function todoContextText(state, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS, mode = 'single-active') {
  if (state === null || state === undefined) return ''
  const todos = Array.isArray(state.todos) ? state.todos : []
  if (todos.length === 0) return ''

  const { pending, inProgress, completed } = tallyOf(todos)
  const quote = item => quoteTodoContent(item?.content ?? '')
  const active = todos.filter(item => item?.status === 'in_progress').map(quote)

  let text = `Current todo list (session state): ${completed} completed, ${inProgress} in progress, ${pending} pending.`
  if (active.length > 0) {
    text += ` in_progress: ${active.join(', ')}.`
  } else if (pending > 0) {
    text += ' No task is in_progress: call todo_write to set the next item in_progress.'
  }
  text += ` writeSeq: ${state.writeSeq}. Repeating the same list is a legal no-op.`
  text += '\n' + todos.map((item, index) => `${index + 1}. [${item?.status}] ${quote(item)}`).join('\n')

  let stale = ''
  if (inProgress > 0 || pending > 0) {
    if (mode === 'single-active') stale = staleReminderText(state.stepsSinceWrite, staleAfterSteps, false)
    else if (mode === 'parallel-safe') stale = staleReminderText(state.stepsSinceWrite, staleAfterSteps, true)
  }
  if (stale !== '') text += `\n${stale}`
  return text
}

/**
 * Text for the turn-stopping guard; '' when the list has no in_progress item.
 * @internal Test seam — not a public plugin API.
 */
export function todoGuardText(state) {
  if (state === null || state === undefined) return ''
  const todos = state.todos
  if (!Array.isArray(todos)) return ''
  const active = todos
    .filter(item => item?.status === 'in_progress')
    .map(item => String(item.content ?? ''))
  if (active.length === 0) return ''
  const shown = active.slice(0, 3).map(content => quoteTodoContent(content)).join(', ')
  const extra = active.length > 3 ? ` (+${active.length - 3} more)` : ''
  return `The todo list still has ${active.length} in_progress item(s): ${shown}${extra}. `
    + 'Before ending the turn, call todo_write: mark only that one completed (only with verification evidence) and set the next item in_progress; '
    + 'otherwise return it to pending and state what is missing. '
    + 'Do NOT mark multiple items completed. Do not end the turn with an in_progress todo.'
}

/** Normalize host wording: drop inline backticks and collapse whitespace/case. */
function normalizeTodoDescription(description) {
  return description.replace(/`/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * Classify the active-status clause in the visible todo_write description.
 * Unknown or conflicting wording is not guessed; callers back off.
 * @internal Test seam — not a public plugin API.
 * @param {unknown} description
 * @returns {'parallel' | 'single-active' | 'unknown'}
 */
export function classifyTodoDescription(description) {
  if (typeof description !== 'string') return 'unknown'
  const normalized = normalizeTodoDescription(description)
  const parallel = normalized.includes(PARALLEL_DESCRIPTION_CLAUSE)
  const single = normalized.includes(SINGLE_ACTIVE_DESCRIPTION_CLAUSE)
  if (parallel === single) return 'unknown'
  return parallel ? 'parallel' : 'single-active'
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function classifyToolDefinition(definition) {
  if (definition === undefined || definition === null) return { status: 'hidden' }
  let description
  try {
    description = definition.description
  } catch (error) {
    return { status: 'unavailable', reason: `todo_write definition unreadable: ${errorMessage(error)}` }
  }
  if (typeof description !== 'string') {
    return { status: 'unavailable', reason: 'todo_write description is not a string' }
  }
  return { status: 'visible', definition, description }
}

/**
 * Inspect the step's directly declared todo_write definition via `context.toolStep`.
 * @internal Test seam — not a public plugin API.
 */
export function inspectTodoTool(context) {
  const toolStep = context?.toolStep
  if (toolStep === undefined || toolStep === null) return { status: 'unavailable', reason: 'toolStep missing' }
  let declarations
  try {
    declarations = toolStep.declarations
  } catch (error) {
    return { status: 'unavailable', reason: `toolStep.declarations failed: ${errorMessage(error)}` }
  }
  if (!Array.isArray(declarations)) return { status: 'unavailable', reason: 'toolStep.declarations missing' }
  let definition
  try {
    definition = declarations.find(entry => entry?.name === TODO_TOOL_NAME)
  } catch (error) {
    return { status: 'unavailable', reason: `toolStep.declarations failed: ${errorMessage(error)}` }
  }
  return classifyToolDefinition(definition)
}

/**
 * Inspect the step-pinned `tools:sdk` section rendered by `PtcToolRegistry`.
 * Only matches top-level `ToolArgsMap` members (2-space indent) so nested
 * parameter fields cannot spoof visibility.
 * @internal Test seam — not a public plugin API.
 */
export function inspectPtcSdkTodoTool(sdkText) {
  if (typeof sdkText !== 'string' || sdkText.trim() === '') return { status: 'hidden' }
  const marker = 'interface ToolArgsMap {'
  const start = sdkText.indexOf(marker)
  if (start < 0) return { status: 'unavailable', reason: 'tools:sdk ToolArgsMap missing' }
  const lines = sdkText.slice(start + marker.length).split('\n')
  const memberPrefix = `  ${TODO_TOOL_NAME}:`
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line === '}') break
    if (!line.startsWith(memberPrefix)) continue
    const prev = i > 0 ? lines[i - 1] : undefined
    if (typeof prev === 'string' && prev.startsWith('  /** ') && prev.endsWith(' */')) {
      const description = prev.slice('  /** '.length, -' */'.length).replaceAll(String.raw`*\/`, '*/')
      return { status: 'visible', description }
    }
    return { status: 'visible', description: '' }
  }
  return { status: 'hidden' }
}

/**
 * Inspect todo_write during `tools/pre-execute`. Prefers `exec.definition`,
 * which DSH pins for both Native and PTC nested calls; falls back to
 * `exec.toolStep` when `definition` is absent.
 * @internal Test seam — not a public plugin API.
 */
export function inspectExecutionTodoTool(exec) {
  if (exec?.definition !== undefined && exec?.definition !== null) {
    return classifyToolDefinition(exec.definition)
  }
  if (exec?.toolStep !== undefined && exec?.toolStep !== null) {
    return inspectTodoTool(exec)
  }
  return { status: 'unavailable', reason: 'exec.definition and toolStep missing' }
}

/**
 * Inspect the scope-visible registered todo_write definition via `ctx.tools.get`.
 * @internal Test seam — not a public plugin API.
 */
export function inspectRegisteredTodoTool(ctx, agent) {
  if (ctx?.tools === undefined || ctx.tools === null) return { status: 'unavailable', reason: 'tools service missing' }
  if (typeof ctx.tools.get !== 'function') return { status: 'unavailable', reason: 'tools.get missing' }
  let definition
  try {
    definition = ctx.tools.get(TODO_TOOL_NAME, agent)
  } catch (error) {
    return { status: 'unavailable', reason: `tools.get failed: ${errorMessage(error)}` }
  }
  return classifyToolDefinition(definition)
}

/**
 * Inspect todo_write for the runtime-context refresh path. When `context.toolStep`
 * is explicitly provided, it is authoritative. Otherwise reuses the last
 * step-pinned visibility cached from `system-prompt/assemble` (covering PTC
 * bindings and step-level hiding), falling back to `ctx.tools.get(todo_write, agent)`
 * only when no assembly cache exists.
 * @internal Test seam — not a public plugin API.
 */
export function inspectRefreshTodoTool(ctx, context, cachedInfo) {
  if (context?.toolStep !== undefined && context?.toolStep !== null) {
    return inspectTodoTool(context)
  }
  if (cachedInfo !== undefined) return cachedInfo
  return inspectRegisteredTodoTool(ctx, context?.agent)
}

function contractTextForMode(mode) {
  if (mode === 'single-active') return TODO_CONTRACT_TEXT
  if (mode === 'parallel-safe') return TODO_PARALLEL_CONTRACT_TEXT
  return ''
}

function cacheKeyOf(context) {
  const candidate = context?.agent ?? context?.scope
  return candidate !== undefined && candidate !== null && typeof candidate === 'object' ? candidate : undefined
}

/**
 * Resolve the active discipline mode from inspected tool info and configured policy.
 * @internal Test seam — not a public plugin API.
 */
export function resolveDisciplineMode(info, policy = DEFAULT_PARALLEL_POLICY) {
  if (policy === 'off' || info?.status !== 'visible') return 'off'
  if (policy === 'single-active') return 'single-active'
  const descriptionMode = classifyTodoDescription(info.description)
  if (descriptionMode === 'unknown') return 'off'
  if (descriptionMode === 'single-active') return 'single-active'
  return 'parallel-safe'
}

/**
 * Parallel-safe turn-stopping guard text; fires whenever any in_progress item
 * remains at turn-stopping, and includes the stale boundary when also stale.
 * @internal Test seam — not a public plugin API.
 */
export function todoParallelGuardText(state, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS) {
  if (state === null || state === undefined) return ''
  const todos = state.todos
  if (!Array.isArray(todos)) return ''
  const active = todos
    .filter(item => item?.status === 'in_progress')
    .map(item => String(item.content ?? ''))
  if (active.length === 0) return ''
  const shown = active.slice(0, 3).map(content => quoteTodoContent(content)).join(', ')
  const extra = active.length > 3 ? ` (+${active.length - 3} more)` : ''
  const isStale = Number.isFinite(state.stepsSinceWrite) && state.stepsSinceWrite >= staleAfterSteps
  const prefix = isStale
    ? `The todo list has been stale for at least ${Math.floor(state.stepsSinceWrite / staleAfterSteps) * staleAfterSteps} steps with ${active.length} in_progress item(s): ${shown}${extra}. `
    : `The todo list still has ${active.length} in_progress item(s): ${shown}${extra}. `
  return prefix
    + 'Before ending the turn, call todo_write to reconcile the list: mark verified items completed (with verification evidence), '
    + 'return stopped or blocked items to pending, and keep in_progress only for work still actively running in the background; '
    + 'several in_progress items are allowed in parallel.'
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ staleAfterSteps?: number, parallelPolicy?: string, audit?: boolean, guard?: boolean }} [config]
 */
export async function apply(ctx, config = {}) {
  const { staleAfterSteps, parallelPolicy, audit, guard } = Config(config)
  const diagnostics = new Set()
  const warnOnce = (key, message) => {
    if (diagnostics.has(key)) return
    diagnostics.add(key)
    if (typeof ctx.logger?.warn === 'function') ctx.logger.warn(message)
    else console.warn(message)
  }
  const warnTool = info => {
    if (parallelPolicy === 'off' || info?.status !== 'unavailable') return
    warnOnce(`tool:${info.reason}`, `dsh-todo-context: todo_write unavailable (${info.reason}).`)
  }
  const warnDescription = info => {
    if (info?.status !== 'visible') return
    const descriptionMode = classifyTodoDescription(info.description)
    if (parallelPolicy === 'parallel-safe' && descriptionMode === 'unknown') {
      warnOnce(
        `desc-unknown:${info.description}`,
        `dsh-todo-context: unrecognized todo_write description (${quoteTodoContent(info.description)}); backing off without a contract.`,
      )
      return
    }
    if (parallelPolicy === 'single-active' && descriptionMode === 'parallel') {
      warnOnce(
        `desc-conflict:${info.description}`,
        `dsh-todo-context: parallelPolicy "single-active" overrides host parallel todo_write description (${quoteTodoContent(info.description)}); parallel writes may be rejected when audit is enabled.`,
      )
    }
  }
  const warnReq = (site, error) => {
    const reason = errorMessage(error)
    warnOnce(`req:${site}:${reason}`, `dsh-todo-context: internal error in ${site} (${reason}).`)
  }
  const inspectInfo = info => {
    warnTool(info)
    warnDescription(info)
    return info
  }

  const todoContext = await ctx.sessionProjections.register({
    key: 'todoContext',
    // Plain state: no wire block, so this projection stays host-only.
    stateSchema: {
      parse: value => parseTodoState(value, problem => {
        warnOnce(
          `state:${problem}`,
          `dsh-todo-context: invalid todo state (${problem}); discarding corrupted cache row.`,
        )
      }),
    },
    stateVersion: TODO_STATE_VERSION,
    init: () => initialTodoState(),
    apply: foldTodoContext,
  })

  // Step-pinned visibility captured at system-prompt/assemble so refreshContext
  // and agent/turn-stopping stay consistent under both Native and PTC roots.
  let lastStepInfo = new WeakMap()
  ctx.on('tools/change', () => {
    lastStepInfo = new WeakMap()
  })

  // Hard gate (opt-in): audit todo_write against the accepted list before the
  // body runs. A denial never dispatches, so no todo/write event is appended and
  // state stays untouched. State read failures propagate loudly (never bypass).
  ctx.on('tools/pre-execute', async (exec, next) => {
    if (exec.name !== TODO_TOOL_NAME) return next()
    const info = inspectInfo(inspectExecutionTodoTool(exec))
    const mode = resolveDisciplineMode(info, parallelPolicy)
    if (mode === 'off' || !audit) return next()
    const session = exec.agent?.session
    const state = session === undefined || session === null ? null : todoContext.stateOf(session)
    const prev = Array.isArray(state?.todos) ? state.todos : []
    const nextTodos = exec.arguments?.todos
    const parallel = mode === 'parallel-safe'
    const verdict = auditTodoWrite(prev, nextTodos, { parallel })
    if (verdict.verdict !== 'deny') return next()
    return { kind: 'deny', reason: todoDenyReason(prev, nextTodos, verdict, { parallel }) }
  })

  // Static guidance lives in the system prompt and is contributed when
  // todo_write is directly declared in toolStep (Native) or populated below in
  // the system-prompt/assemble waterfall from tools:sdk (PTC).
  ctx.systemPrompt.section({
    name: 'todo:contract',
    order: ctx.systemPrompt.getSectionOrder('TOOL_GOAL') + 1,
    text: context => {
      try {
        const info = inspectInfo(inspectTodoTool(context))
        const mode = resolveDisciplineMode(info, parallelPolicy)
        return contractTextForMode(mode)
      } catch (error) {
        warnReq('todo:contract', error)
        return ''
      }
    },
    interpolate: false,
  })

  // Runtime context obeys the host includeRuntimeContext switch (no required: true).
  ctx.systemPrompt.context({
    name: 'todo:current',
    order: ctx.systemPrompt.getContextOrder('WORKING_DIRECTORY') + 1,
    interpolate: false,
    text: context => {
      if (context.agent === undefined) return ''
      try {
        const key = cacheKeyOf(context)
        const cached = key === undefined ? undefined : lastStepInfo.get(key)
        const info = inspectInfo(inspectRefreshTodoTool(ctx, context, cached))
        if (info.status !== 'visible') return ''
        const mode = resolveDisciplineMode(info, parallelPolicy)
        return todoContextText(todoContext.stateOf(context.agent.session), staleAfterSteps, mode)
      } catch (error) {
        warnReq('todo:current', error)
        return ''
      }
    },
  })

  // Under a PTC root, `tools:sdk` (order 5000) renders after `todo:contract`
  // (order 2401), and `ctx.tools.get()` only exposes `run_code`. Resolve the
  // step-pinned SDK bindings here, cache visibility for refreshContext/guard,
  // and update existing entries (respecting host includeRuntimeContext).
  ctx.on('system-prompt/assemble', (assembly, context, next) => {
    try {
      let info = inspectTodoTool(context)
      let fromPtcSdk = false
      if (info.status === 'hidden' && Array.isArray(assembly?.sections)) {
        const sdkSection = assembly.sections.find(section => section?.name === 'tools:sdk')
        if (sdkSection !== undefined && typeof sdkSection.text === 'string' && sdkSection.text.trim() !== '') {
          info = inspectPtcSdkTodoTool(sdkSection.text)
          fromPtcSdk = true
        }
      }
      if (info.status === 'visible' || info.status === 'hidden') {
        const key = cacheKeyOf(context)
        if (key !== undefined) lastStepInfo.set(key, info)
      }
      if (fromPtcSdk) {
        inspectInfo(info)
        const mode = resolveDisciplineMode(info, parallelPolicy)
        const contractSection = Array.isArray(assembly?.sections)
          ? assembly.sections.find(section => section?.name === 'todo:contract')
          : undefined
        if (contractSection !== undefined) contractSection.text = contractTextForMode(mode)
        const currentContext = Array.isArray(assembly?.contexts)
          ? assembly.contexts.find(entry => entry?.name === 'todo:current')
          : undefined
        if (currentContext !== undefined && context?.agent !== undefined && info.status === 'visible') {
          currentContext.text = todoContextText(todoContext.stateOf(context.agent.session), staleAfterSteps, mode)
        }
      }
    } catch (error) {
      warnReq('system-prompt/assemble', error)
    }
    return next()
  })

  // Opt-in turn-stopping guard: steer at most once per turn when an in_progress
  // todo remains (in parallel-safe mode, mentions stale boundary when also stale).
  ctx.on('agent/turn-stopping', ({ agent }) => {
    if (agent === undefined || agent === null || typeof agent.steer !== 'function') return
    let state
    let mode
    try {
      const info = inspectInfo(lastStepInfo.get(agent) ?? inspectRegisteredTodoTool(ctx, agent))
      mode = resolveDisciplineMode(info, parallelPolicy)
      if (mode === 'off' || !guard) return
      state = todoContext.stateOf(agent.session)
    } catch (error) {
      warnReq('agent/turn-stopping', error)
      return
    }
    if (state?.guardFired === true) return
    const text = mode === 'parallel-safe'
      ? todoParallelGuardText(state, staleAfterSteps)
      : todoGuardText(state)
    if (text === '') return
    const isStale = mode === 'parallel-safe'
      && Number.isFinite(state?.stepsSinceWrite)
      && state.stepsSinceWrite >= staleAfterSteps
    try {
      agent.steer({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: {
          kind: GUARD_SOURCE_KIND,
          form: 'notice',
          summary: isStale
            ? 'stale todo list still has an in_progress item'
            : 'todo list still has an in_progress item',
        },
      })
    } catch (error) {
      warnReq('agent/turn-stopping:steer', error)
    }
  })
}

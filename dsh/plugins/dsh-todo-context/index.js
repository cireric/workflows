/**
 * dsh-todo-context — the model-facing Todo workflow layer for DeepSeek Harness.
 *
 * Around the official todo_write tool this plugin provides:
 *  - `todo:contract`: a system-prompt section with the todo discipline
 *    (single-active default; a parallel-safe variant is available by policy).
 *  - `todo:current`: a runtime-context contribution that re-presents the
 *    current list after todo/write with changed writeSeq on every accepted write.
 *  - a stale reminder whose wording follows the active discipline mode.
 *  - a tools/pre-execute audit gate for single-active (and opt-in parallel-safe) writes.
 *  - an agent/turn-stopping guard (single-active always; parallel-safe opt-in when stale).
 *
 * parallelPolicy: parallel-safe (default), auto (legacy backoff), single-active (force),
 * parallel-safe (short parallel contract + neutral stale; audit/guard opt-in), off.
 *
 * Extension points: ctx.sessionProjections.register, ctx.systemPrompt.section,
 * ctx.systemPrompt.context, ctx.on('tools/pre-execute'), ctx.on('agent/turn-stopping').
 */

import { randomUUID } from 'node:crypto'
import Schema from '@deepseek-ai/schemastery'
import { AUDIT_CODES, auditTodoWrite } from './audit.js'
import { quoteTodoContent, tallyOf, todoDenyReason } from './deny-reason.js'
import { foldTodoContext, GUARD_SOURCE_KIND, initialTodoState, parseTodoState, TODO_STATE_VERSION } from './state.js'

export { AUDIT_CODES, AUDIT_PRIORITY, auditTodoWrite } from './audit.js'

export const name = 'dsh-todo-context'
export const inject = ['systemPrompt', 'sessionProjections', 'tools']

const DEFAULT_STALE_AFTER_STEPS = 10
const TODO_TOOL_NAME = 'todo_write'
// Normalized host clauses; classification backs off on unknown or conflicting wording.
const SINGLE_ACTIVE_DESCRIPTION_CLAUSE = 'keep exactly one todo in_progress'
const PARALLEL_DESCRIPTION_CLAUSE = 'several only when work runs in parallel'
const PARALLEL_POLICIES = Object.freeze(['auto', 'single-active', 'parallel-safe', 'off'])
const DEFAULT_PARALLEL_POLICY = 'parallel-safe'

/** Loader schema: stale threshold plus parallel discipline controls. */
export const Config = Schema.object({
  staleAfterSteps: Schema.natural().min(1).default(DEFAULT_STALE_AFTER_STEPS),
  parallelPolicy: Schema.union([...PARALLEL_POLICIES]).default(DEFAULT_PARALLEL_POLICY),
  audit: Schema.boolean().default(false),
  guard: Schema.boolean().default(false),
})

/** One machine-checkable contract rule per audit code (the evidence rule is not checkable). */
export const TODO_CONTRACT_RULES = Object.freeze([
  { code: AUDIT_CODES.H3, text: 'At most one item may be `in_progress` at a time.' },
  { code: AUDIT_CODES.H1, text: 'At most one item may become `completed` per write.' },
  { code: AUDIT_CODES.H2, text: 'Only an item that was `in_progress` may become `completed`.' },
  { code: AUDIT_CODES.H5, text: 'A first write cannot contain `completed`.' },
  { code: AUDIT_CODES.H4, text: 'Completed items are immutable: same content, same status.' },
])

/** A legal first todo_write argument, same shape as the tool's `todos` array. */
export const TODO_CONTRACT_EXAMPLE = Object.freeze([
  { content: 'run the test suite', status: 'in_progress' },
  { content: 'fix the failing test', status: 'pending' },
])

export const TODO_CONTRACT_TEXT = [
  '## Todo discipline (todo_write)',
  '',
  'Use `todo_write` for multi-step work only: aim for 3–8 independently verifiable items, one observable outcome each — that range is guidance, not a limit. Each call replaces the whole list: always send every item. The list is turn-scoped: a new turn starts from an empty list — do not re-submit the list from a previous turn.',
  ...TODO_CONTRACT_RULES.map(rule => `- ${rule.text}`),
  '- Mark an item `completed` only with verification evidence (command output, test result, diff, file:line); if it is not verified, leave it `in_progress` and state what is missing.',
  '- Add new items as `pending` at any time; reword or delete pending or in_progress items when scope changes.',
  '- Before the final answer, re-read the list: no item may remain `in_progress`; name any `pending` item you did not finish.',
  `- Example \`todo_write\` argument (todos array): ${JSON.stringify(TODO_CONTRACT_EXAMPLE)}`,
].join('\n')


export const TODO_PARALLEL_CONTRACT_RULES = Object.freeze([
  { code: AUDIT_CODES.H5, text: 'A first write cannot contain `completed`.' },
  { code: AUDIT_CODES.H2, text: 'Only an item that was `in_progress` may become `completed`.' },
  { code: AUDIT_CODES.H4, text: 'Completed items are immutable: same content, same status.' },
])

/** A legal first write for a parallel-capable host: two active items, one pending. */
export const TODO_PARALLEL_CONTRACT_EXAMPLE = Object.freeze([
  { content: 'implement the parser', status: 'in_progress' },
  { content: 'implement the report', status: 'in_progress' },
  { content: 'run integration tests', status: 'pending' },
])

export const TODO_PARALLEL_CONTRACT_TEXT = [
  '## Todo discipline (todo_write, parallel work)',
  '',
  'Use `todo_write` for multi-step work only: aim for 3–8 independently verifiable items, one observable outcome each — that range is guidance, not a limit. Each call replaces the whole list: always send every item. The list is turn-scoped: a new turn starts from an empty list — do not re-submit the list from a previous turn.',
  '- Several items may be `in_progress` at once only while those tasks are actively being worked on or verified; do not move a pending task to `in_progress` before you start it.',
  ...TODO_PARALLEL_CONTRACT_RULES.map(rule => `- ${rule.text}`),
  '- Mark an item `completed` only with verification evidence (command output, test result, diff, file:line); if it is not verified, leave it `in_progress` and state what is missing.',
  '- When an item has verification evidence, mark it completed in the next `todo_write`; one write may mark several completed only when the same verification already proved them. Do not keep verified items open just to batch them later.',
  '- Add new items as `pending` at any time; reword or delete pending or in_progress items when scope changes.',
  '- Before the final answer, re-read the list: name any `in_progress` or `pending` item you did not finish; do not claim it is done.',
  `- Example \`todo_write\` argument (todos array): ${JSON.stringify(TODO_PARALLEL_CONTRACT_EXAMPLE)}`,
].join('\n')
/**
 * Step-count stale reminder. The text changes at every staleAfterSteps
 * boundary (10/20/30/40…, no cap), so an ignored reminder is a new runtime
 * context snapshot instead of disappearing after one step. The parallel-safe
 * wording is neutral about how many items are in_progress.
 */
export function staleReminderText(stepsSinceWrite, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS, parallel = false) {
  if (!Number.isFinite(stepsSinceWrite) || stepsSinceWrite < staleAfterSteps) return ''
  const boundary = Math.floor(stepsSinceWrite / staleAfterSteps) * staleAfterSteps
  if (parallel) {
    return `Todo list stale: todo_write has not been called for at least ${boundary} steps. Call todo_write now to reconcile the list: mark verified items completed and update in_progress or pending items.`
  }
  return `Todo list stale: todo_write has not been called for at least ${boundary} steps. Call todo_write now: mark the verified item completed and set the next item in_progress.`
}

/** Render the short context line; '' removes the contribution. */
export function todoContextText(state, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS, mode = 'single-active') {
  if (state === null || state === undefined) return ''
  const todos = Array.isArray(state.todos) ? state.todos : []
  if (todos.length === 0) return ''

  const resolvedMode = mode === true ? 'off' : (mode === false || mode === undefined || mode === null ? 'single-active' : mode)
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
    if (resolvedMode === 'single-active') stale = staleReminderText(state.stepsSinceWrite, staleAfterSteps, false)
    else if (resolvedMode === 'parallel-safe') stale = staleReminderText(state.stepsSinceWrite, staleAfterSteps, true)
  }
  if (stale !== '') text += `\n${stale}`
  return text
}
/** Text for the turn-stopping guard; '' when the list has no in_progress item. */
export function todoGuardText(state) {
  if (state === null || state === undefined) return ''
  const todos = state.todos
  if (!Array.isArray(todos)) return ''
  const active = todos
    .filter(item => item?.status === 'in_progress')
    .map(item => String(item.content ?? ''))
  if (active.length === 0) return ''
  const shown = active.slice(0, 3).map(content => JSON.stringify(content)).join(', ')
  const extra = active.length > 3 ? ` (+${active.length - 3} more)` : ''
  return `The todo list still has ${active.length} in_progress item(s): ${shown}${extra}. `
    + 'Before ending the turn, call todo_write: mark only that one completed (only with verification evidence) and set the next item in_progress; '
    + 'otherwise leave it in_progress or return it to pending and state what is missing. '
    + 'Do NOT mark multiple items completed. Do not end the turn with an in_progress todo.'
}

/** The todo_write definition this step sees, when the tool set exposes one. */
export function todoToolDefinition(context) {
  const toolSet = context?.toolSet
  if (toolSet === undefined || toolSet === null || typeof toolSet.view !== 'function') return undefined
  const scope = context.scope ?? context.agent
  if (scope === undefined) return undefined
  try {
    return toolSet.view(scope).get(TODO_TOOL_NAME)
  } catch {
    return undefined
  }
}

/** Normalize host wording: drop inline backticks and collapse whitespace/case. */
function normalizeTodoDescription(description) {
  return description.replace(/`/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * Classify the active-status clause in the visible todo_write description.
 * Unknown or conflicting wording is not guessed; callers back off.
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

/** Whether the visible todo_write description advertises parallel work. */
export function isParallelDescription(description) {
  return classifyTodoDescription(description) === 'parallel'
}

/** Whether this execution's step admits the parallel todo_write description. */
export function isParallelTodoExecution(exec) {
  return isParallelDescription(todoToolDefinition({ toolSet: exec?.toolSet, scope: exec?.agent })?.description)
}

/** Inspect the step's visible todo_write definition and classify how it was found. */
export function inspectTodoTool(context) {
  const toolSet = context?.toolSet
  if (toolSet === undefined || toolSet === null) return { status: 'unavailable', reason: 'toolSet missing' }
  if (typeof toolSet.view !== 'function') return { status: 'unavailable', reason: 'toolSet.view missing' }
  const scope = context?.scope ?? context?.agent
  if (scope === undefined || scope === null) return { status: 'unavailable', reason: 'toolSet scope missing' }
  let view
  try {
    view = toolSet.view(scope)
  } catch (error) {
    return { status: 'unavailable', reason: `toolSet.view failed: ${errorMessage(error)}` }
  }
  if (view === null || view === undefined || typeof view.get !== 'function') {
    return { status: 'unavailable', reason: 'toolSet view malformed' }
  }
  let definition
  try {
    definition = view.get(TODO_TOOL_NAME)
  } catch (error) {
    return { status: 'unavailable', reason: `toolSet view failed: ${errorMessage(error)}` }
  }
  return classifyToolDefinition(definition)
}

/** Inspect the registered todo_write definition used by the turn-stopping guard. */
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

/** Resolve the active discipline from inspected tool info and configured policy. */
export function resolveDisciplineMode(info, policy = DEFAULT_PARALLEL_POLICY) {
  if (policy === 'off') return 'off'
  if (policy === 'single-active') return 'single-active'
  if (info?.status !== 'visible') return 'off'
  const descriptionMode = classifyTodoDescription(info.description)
  if (descriptionMode === 'unknown') return 'off'
  if (descriptionMode === 'single-active') return 'single-active'
  return policy === 'parallel-safe' ? 'parallel-safe' : 'off'
}

/** Parallel-safe turn-stopping guard text; only fires once the list is stale. */
export function todoParallelGuardText(state, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS) {
  if (state === null || state === undefined) return ''
  if (!Number.isFinite(state.stepsSinceWrite) || state.stepsSinceWrite < staleAfterSteps) return ''
  const todos = state.todos
  if (!Array.isArray(todos)) return ''
  const active = todos
    .filter(item => item?.status === 'in_progress')
    .map(item => String(item.content ?? ''))
  if (active.length === 0) return ''
  const shown = active.slice(0, 3).map(content => JSON.stringify(content)).join(', ')
  const extra = active.length > 3 ? ` (+${active.length - 3} more)` : ''
  const boundary = Math.floor(state.stepsSinceWrite / staleAfterSteps) * staleAfterSteps
  return `The todo list has been stale for at least ${boundary} steps with ${active.length} in_progress item(s): ${shown}${extra}. `
    + 'Before ending the turn, call todo_write to reconcile the list: mark only verified items completed (with verification evidence) and update unfinished items; several in_progress items are allowed in parallel. '
    + 'Do not end the turn with stale in_progress todos.'
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ staleAfterSteps?: number, parallelPolicy?: string, audit?: boolean, guard?: boolean }} [config]
 */
export async function apply(ctx, config = {}) {
  const resolved = Config(config)
  // Schema.object passes unknown keys through; reject the removed key explicitly.
  if (Object.hasOwn(resolved, 'maxStaleReminders')) {
    throw new Error(
      'dsh-todo-context: config key "maxStaleReminders" was removed in v0.3.0; stale reminders are now uncapped. '
      + `Remove the key and use "staleAfterSteps" (default ${DEFAULT_STALE_AFTER_STEPS}) to set the reminder interval.`,
    )
  }
  const { staleAfterSteps, parallelPolicy, audit, guard } = resolved
  const diagnostics = new Set()
  const warnOnce = (key, message) => {
    if (diagnostics.has(key)) return
    diagnostics.add(key)
    if (typeof ctx.logger?.warn === 'function') ctx.logger.warn(message)
    else console.warn(message)
  }
  const warnUnavailable = info => {
    if (info?.status !== 'unavailable') return
    warnOnce(`unavailable:${info.reason}`, `dsh-todo-context: todo_write mode unavailable (${info.reason}).`)
  }
  const warnMode = info => {
    if (info?.status !== 'visible' || parallelPolicy === 'off' || parallelPolicy === 'single-active') return
    const descriptionMode = classifyTodoDescription(info.description)
    if (descriptionMode === 'unknown') {
      warnOnce(
        'description-unknown',
        'dsh-todo-context: unrecognized todo_write description; expected the host single-active or parallel active-status clause. Backing off without a contract.',
      )
      return
    }
    if (descriptionMode === 'parallel' && parallelPolicy === 'auto') {
      warnOnce(
        'parallel-auto-backoff',
        'dsh-todo-context: parallel todo_write detected while parallelPolicy is "auto"; parallel guidance is disabled. Set parallelPolicy: "parallel-safe" to enable it.',
      )
    }
  }
  const inspectContext = context => {
    const info = inspectTodoTool(context)
    warnUnavailable(info)
    warnMode(info)
    return info
  }

  const todoContext = await ctx.sessionProjections.register({
    key: 'todoContext',
    // Plain state: no wire block, so this projection stays host-only.
    stateSchema: {
      parse: value => parseTodoState(value, (problem) => {
        const message = `dsh-todo-context: invalid todo state (${problem}); using the empty state`
        if (typeof ctx.logger?.warn === 'function') ctx.logger.warn(message)
        else console.warn(message)
      }),
    },
    stateVersion: TODO_STATE_VERSION,
    init: () => initialTodoState(),
    apply: foldTodoContext,
  })

  // Hard gate: audit todo_write against the accepted list before the body
  // runs. A denial never dispatches, so no todo/write event is appended and
  // the state, stepsSinceWrite and lastWriteAudit stay untouched.
  ctx.on('tools/pre-execute', async (exec, next) => {
    if (exec.name !== TODO_TOOL_NAME) return next()
    const info = inspectContext({ toolSet: exec.toolSet, scope: exec.agent })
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

  // Static guidance lives in the system prompt and is contributed only when
  // todo_write is actually in this step's tool set and the active policy is not off.
  ctx.systemPrompt.section({
    name: 'todo:contract',
    order: ctx.systemPrompt.getSectionOrder('TOOL_GOAL') + 1,
    text: context => {
      const info = inspectContext(context)
      if (info.status !== 'visible') return ''
      const mode = resolveDisciplineMode(info, parallelPolicy)
      if (mode === 'single-active') return TODO_CONTRACT_TEXT
      if (mode === 'parallel-safe') return TODO_PARALLEL_CONTRACT_TEXT
      return ''
    },
    interpolate: false,
  })

  ctx.systemPrompt.context({
    name: 'todo:current',
    order: ctx.systemPrompt.getContextOrder('WORKING_DIRECTORY') + 1,
    // Operational context: keep it even when optional runtime context is off.
    required: true,
    interpolate: false,
    text: context => {
      if (context.agent === undefined) return ''
      try {
        const info = inspectContext(context)
        const mode = resolveDisciplineMode(info, parallelPolicy)
        return todoContextText(todoContext.stateOf(context.agent.session), staleAfterSteps, mode)
      } catch {
        // A malfunctioning context contribution must not break a model request.
        return ''
      }
    },
  })

  // A turn about to close with an in_progress todo gets exactly one steering
  // step to reconcile the list (agent/turn-stopping is the serial checkpoint
  // before the turn commits; agent.steer() makes the loop re-read its inbox
  // and run another step). The ledger's guardFired flag (set when the steer
  // message is spliced into the inbox) keeps a model that ignores the steer
  // from spinning the loop; turn/start resets it.
  ctx.on('agent/turn-stopping', ({ agent }) => {
    if (agent === undefined || agent === null || typeof agent.steer !== 'function') return
    let state
    let mode
    try {
      const info = inspectRegisteredTodoTool(ctx, agent)
      warnUnavailable(info)
      warnMode(info)
      mode = resolveDisciplineMode(info, parallelPolicy)
      if (mode === 'off' || !guard) return
      state = todoContext.stateOf(agent.session)
    } catch {
      return
    }
    if (state?.guardFired === true) return
    const text = mode === 'parallel-safe'
      ? todoParallelGuardText(state, staleAfterSteps)
      : todoGuardText(state)
    if (text === '') return
    try {
      agent.steer({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: {
          kind: GUARD_SOURCE_KIND,
          form: 'notice',
          summary: mode === 'parallel-safe'
            ? 'stale todo list still has an in_progress item'
            : 'todo list still has an in_progress item',
        },
      })
    } catch {
      // The host may have disposed the agent at this boundary.
    }
  })
}

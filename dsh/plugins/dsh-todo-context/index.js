/**
 * dsh-todo-context — the model-facing Todo workflow layer for DeepSeek Harness.
 *
 * Three pieces around the official todo_write tool:
 *  - `todo:contract`: a system-prompt section with the todo discipline; it is
 *    contributed only when todo_write is in the step's visible tool set and its
 *    description is the single-active variant (parallel descriptions opt out of
 *    the whole layer).
 *  - `todo:current`: a runtime-context contribution that re-presents the
 *    current list after todo/write (todo/write is not a surface event, so the
 *    model would otherwise only recall its original tool call), with
 *    single-lined content and a writeSeq that changes on every accepted write.
 *  - an `agent/turn-stopping` guard that offers one steer when a turn would
 *    close with an in_progress item.
 *
 * The state fold also tracks step staleness: the reminder changes at every
 * staleAfterSteps boundary and is never capped.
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
// dsh-tool-todo's parallel-mode description is the only one that says "several".
const PARALLEL_DESCRIPTION_MARK = 'several'

/** Loader schema: the only config switch is the stale threshold (integer >= 1). */
export const Config = Schema.object({
  staleAfterSteps: Schema.natural().min(1).default(DEFAULT_STALE_AFTER_STEPS),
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

/**
 * Step-count stale reminder. The text changes at every staleAfterSteps
 * boundary (10/20/30/40…, no cap), so an ignored reminder is a new runtime
 * context snapshot instead of disappearing after one step.
 */
export function staleReminderText(stepsSinceWrite, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS) {
  if (!Number.isFinite(stepsSinceWrite) || stepsSinceWrite < staleAfterSteps) return ''
  const boundary = Math.floor(stepsSinceWrite / staleAfterSteps) * staleAfterSteps
  return `Todo list stale: todo_write has not been called for at least ${boundary} steps. Call todo_write now: mark the verified item completed and set the next item in_progress.`
}

/** Render the short context line; '' removes the contribution. */
export function todoContextText(state, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS, parallel = false) {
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

  const stale = (!parallel && (inProgress > 0 || pending > 0))
    ? staleReminderText(state.stepsSinceWrite, staleAfterSteps)
    : ''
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

/** Whether the visible todo_write description advertises parallel work. */
export function isParallelDescription(description) {
  return typeof description === 'string' && description.includes(PARALLEL_DESCRIPTION_MARK)
}

/** Whether this execution's step admits the parallel todo_write description. */
export function isParallelTodoExecution(exec) {
  return isParallelDescription(todoToolDefinition({ toolSet: exec?.toolSet, scope: exec?.agent })?.description)
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ staleAfterSteps?: number }} [config]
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
  const { staleAfterSteps } = resolved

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
    if (isParallelTodoExecution(exec)) return next()
    const session = exec.agent?.session
    const state = session === undefined || session === null ? null : todoContext.stateOf(session)
    const prev = Array.isArray(state?.todos) ? state.todos : []
    const nextTodos = exec.arguments?.todos
    const verdict = auditTodoWrite(prev, nextTodos)
    if (verdict.verdict !== 'deny') return next()
    return { kind: 'deny', reason: todoDenyReason(prev, nextTodos, verdict) }
  })

  // Static guidance lives in the system prompt and is contributed only when
  // todo_write is actually in this step's tool set.
  ctx.systemPrompt.section({
    name: 'todo:contract',
    order: ctx.systemPrompt.getSectionOrder('TOOL_GOAL') + 1,
    text: (context) => {
      const definition = todoToolDefinition(context)
      if (definition === undefined) return ''
      if (isParallelDescription(definition.description)) return ''
      return TODO_CONTRACT_TEXT
    },
    interpolate: false,
  })

  ctx.systemPrompt.context({
    name: 'todo:current',
    order: ctx.systemPrompt.getContextOrder('WORKING_DIRECTORY') + 1,
    // Operational context: keep it even when optional runtime context is off.
    required: true,
    interpolate: false,
    text: (context) => {
      if (context.agent === undefined) return ''
      try {
        const definition = todoToolDefinition(context)
        return todoContextText(
          todoContext.stateOf(context.agent.session),
          staleAfterSteps,
          isParallelDescription(definition?.description),
        )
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
    let parallel
    try {
      state = todoContext.stateOf(agent.session)
      parallel = isParallelDescription(ctx.tools?.get?.(TODO_TOOL_NAME, agent)?.description)
    } catch {
      return
    }
    if (parallel) return
    if (state?.guardFired === true) return
    const text = todoGuardText(state)
    if (text === '') return
    try {
      agent.steer({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: GUARD_SOURCE_KIND, form: 'notice', summary: 'todo list still has an in_progress item' },
      })
    } catch {
      // The host may have disposed the agent at this boundary.
    }
  })
}

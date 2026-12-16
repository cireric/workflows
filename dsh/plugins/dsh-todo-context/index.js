/**
 * dsh-todo-context — the model-facing Todo workflow layer for DeepSeek Harness.
 *
 * Three pieces around the official todo_write tool:
 *  - `todo:contract`: a system-prompt section with the todo discipline; it is
 *    contributed only when todo_write is in the step's visible tool set.
 *  - `todo:current`: a runtime-context contribution that re-presents the
 *    current list after todo/write (todo/write is not a surface event, so the
 *    model would otherwise only recall its original tool call).
 *  - an `agent/turn-stopping` guard that offers one steer when a turn would
 *    close with an in_progress item.
 *
 * The state fold also records two hygiene signals: step staleness (bucketed
 * reminders, so ignoring one is visible again after another threshold) and a
 * todo_write that completed several items at once.
 *
 * Extension points: ctx.sessionProjections.register, ctx.systemPrompt.section,
 * ctx.systemPrompt.context, ctx.on('agent/turn-stopping').
 */

import { randomUUID } from 'node:crypto'

export const name = 'dsh-todo-context'
export const inject = ['systemPrompt', 'sessionProjections']

const DEFAULT_STALE_AFTER_STEPS = 10
const DEFAULT_MAX_STALE_REMINDERS = 3
const TODO_TOOL_NAME = 'todo_write'

export const TODO_CONTRACT_TEXT = [
  '## Todo discipline (todo_write)',
  '',
  'Use `todo_write` for multi-step work only: 3–8 independently verifiable items, one observable outcome each; merge larger work into phases first. Each call replaces the whole list — always send every item.',
  '- Keep exactly one item `in_progress` while work is sequential (more only when work truly runs in parallel), and mark it before you start it.',
  "- When an item's acceptance check passes (command output, test result, diff, file:line), immediately call `todo_write`: set that item `completed` and the next item `in_progress` in the same write. Never mark more than one item completed in one call unless they genuinely finished together, and never batch-complete at the end of a turn.",
  '- Mark an item `completed` only when you have that verification evidence. If it is not verified, leave it `in_progress` and state what is missing.',
  '- If the scope changes, rewrite the list immediately: add, remove, or reword items; never keep stale items.',
  '- Before the final answer, re-read the list: no item may remain `in_progress`; name any `pending` item you did not finish.',
].join('\n')

/** Counts only; malformed entries are ignored rather than throwing. */
function tallyOf(todos) {
  let pending = 0
  let inProgress = 0
  let completed = 0
  for (const item of todos) {
    if (item?.status === 'in_progress') inProgress++
    else if (item?.status === 'completed') completed++
    else pending++
  }
  return { pending, inProgress, completed }
}

/**
 * Audit one todo_write against its previous list. The contract requires one
 * verified item completed per write, so count how many newly became completed
 * and how many of those skipped in_progress.
 */
export function auditTodoWrite(previousTodos, nextTodos) {
  const previous = new Map()
  for (const item of Array.isArray(previousTodos) ? previousTodos : []) {
    if (item && typeof item.content === 'string') previous.set(item.content, item.status)
  }
  let newlyCompleted = 0
  let completedFromPending = 0
  for (const item of Array.isArray(nextTodos) ? nextTodos : []) {
    if (item?.status !== 'completed') continue
    const before = previous.get(item.content)
    if (before === 'completed') continue
    newlyCompleted++
    if (before !== 'in_progress') completedFromPending++
  }
  return { newlyCompleted, completedFromPending }
}

/** Fold one committed session event into the plugin's host-only state. */
function foldTodoContext(state, event) {
  if (event.type === 'todo/write') {
    const todos = Array.isArray(event.data?.todos) ? event.data.todos : []
    return {
      todos,
      stepsSinceWrite: 0,
      lastWriteAudit: auditTodoWrite(state?.todos ?? [], todos),
    }
  }
  // tool-todo's own `todos` projection clears on turn/start; mirror it so a
  // stale plan from a previous turn is not re-presented to the model.
  if (event.type === 'turn/start') return state === null ? state : null
  if (event.type === 'step/start' && state !== null) {
    return { ...state, stepsSinceWrite: state.stepsSinceWrite + 1 }
  }
  return state
}

/**
 * Bucketed stale reminder. The text changes once per staleAfterSteps bucket
 * (up to maxStaleReminders), so an ignored reminder becomes a new runtime
 * context snapshot later instead of disappearing after one step.
 */
export function staleReminderText(stepsSinceWrite, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS, maxStaleReminders = DEFAULT_MAX_STALE_REMINDERS) {
  if (!Number.isFinite(stepsSinceWrite) || stepsSinceWrite < staleAfterSteps) return ''
  const bucket = Math.floor(stepsSinceWrite / staleAfterSteps)
  const shown = Math.min(bucket, Math.max(1, maxStaleReminders)) * staleAfterSteps
  return `Todo list stale: todo_write has not been called for at least ${shown} steps. Call todo_write now: mark the verified item completed and set the next item in_progress.`
}

/** A compact follow-up when the last write looks like a contract violation. */
export function todoHygieneText(state) {
  const audit = state?.lastWriteAudit
  if (audit === undefined || audit === null) return ''
  const parts = []
  if (audit.newlyCompleted > 1) {
    parts.push(`The last todo_write marked ${audit.newlyCompleted} items completed in one write — the contract is one verified item per write.`)
  }
  if (audit.completedFromPending > 0) {
    parts.push(`${audit.completedFromPending} item(s) went from pending to completed without in_progress — set the next item in_progress before starting work.`)
  }
  return parts.join(' ')
}

/** Render the short context line; '' removes the contribution. */
export function todoContextText(state, staleAfterSteps = DEFAULT_STALE_AFTER_STEPS, maxStaleReminders = DEFAULT_MAX_STALE_REMINDERS) {
  if (state === null || state === undefined) return ''
  const todos = Array.isArray(state.todos) ? state.todos : []
  if (todos.length === 0) return ''

  const { pending, inProgress, completed } = tallyOf(todos)
  const active = todos.filter(item => item?.status === 'in_progress').map(item => String(item.content ?? ''))

  let text = `Current todo list (session state): ${completed} completed, ${inProgress} in progress, ${pending} pending.`
  if (active.length > 0) {
    text += ` in_progress: ${active.map(content => JSON.stringify(content)).join(', ')}.`
  } else if (pending > 0) {
    text += ' No task is in_progress: call todo_write to set the next item in_progress.'
  }
  text += '\n' + todos.map((item, index) => `${index + 1}. [${item?.status}] ${JSON.stringify(String(item?.content ?? ''))}`).join('\n')

  const stale = (inProgress > 0 || pending > 0)
    ? staleReminderText(state.stepsSinceWrite, staleAfterSteps, maxStaleReminders)
    : ''
  if (stale !== '') text += `\n${stale}`
  const hygiene = todoHygieneText(state)
  if (hygiene !== '') text += `\n${hygiene}`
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
    + 'Before ending the turn, call todo_write: mark finished items completed (only with verification evidence), set the next item in_progress, '
    + 'or return leftover items to pending with a reason. Do not end the turn with an in_progress todo.'
}

/** True only when the step's visible tool set includes todo_write. */
export function todoToolVisible(context) {
  const toolSet = context?.toolSet
  if (toolSet === undefined || toolSet === null || typeof toolSet.view !== 'function') return false
  const scope = context.scope ?? context.agent
  if (scope === undefined) return false
  try {
    return toolSet.view(scope).has(TODO_TOOL_NAME)
  } catch {
    return false
  }
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ staleAfterSteps?: number, maxStaleReminders?: number }} [config]
 */
export async function apply(ctx, config = {}) {
  const requested = config?.staleAfterSteps
  const staleAfterSteps = Number.isInteger(requested) && requested > 0
    ? requested
    : DEFAULT_STALE_AFTER_STEPS
  const requestedMax = config?.maxStaleReminders
  const maxStaleReminders = Number.isInteger(requestedMax) && requestedMax > 0
    ? requestedMax
    : DEFAULT_MAX_STALE_REMINDERS

  const todoContext = await ctx.sessionProjections.register({
    key: 'todoContext',
    // Plain state: no wire block, so this projection stays host-only.
    stateSchema: { parse: value => value },
    stateVersion: 2,
    init: () => null,
    apply: foldTodoContext,
  })

  // Static guidance lives in the system prompt and is contributed only when
  // todo_write is actually in this step's tool set.
  ctx.systemPrompt.section({
    name: 'todo:contract',
    order: ctx.systemPrompt.getSectionOrder('TOOL_GOAL') + 1,
    text: context => (todoToolVisible(context) ? TODO_CONTRACT_TEXT : ''),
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
        return todoContextText(todoContext.stateOf(context.agent.session), staleAfterSteps, maxStaleReminders)
      } catch {
        // A malfunctioning context contribution must not break a model request.
        return ''
      }
    },
  })

  // A turn about to close with an in_progress todo gets exactly one steering
  // step to reconcile the list (agent/turn-stopping is the serial checkpoint
  // before the turn commits; agent.steer() makes the loop re-read its inbox
  // and run another step). The cap keeps a model that ignores the steer from
  // spinning the loop.
  const nudgedTurns = new WeakMap()
  ctx.on('agent/turn-stopping', ({ agent, turn }) => {
    if (agent === undefined || agent === null || typeof agent.steer !== 'function') return
    if (nudgedTurns.get(agent) === turn) return
    let state
    try {
      state = todoContext.stateOf(agent.session)
    } catch {
      return
    }
    const text = todoGuardText(state)
    if (text === '') return
    try {
      agent.steer({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'dsh-todo-context', form: 'notice', summary: 'todo list still has an in_progress item' },
      })
      nudgedTurns.set(agent, turn)
    } catch {
      // The host may have disposed the agent at this boundary.
    }
  })
}

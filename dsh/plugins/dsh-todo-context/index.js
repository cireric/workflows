/**
 * dsh-todo-context — put the session's current todo state back in the model's
 * runtime context and nudge when the list has not been updated for a while.
 *
 * The todo_write tool stores its whole-list snapshot as a `todo/write` session
 * event. That event is not a surface event, so `deriveMessages()` never shows
 * it to the model again; the model only has its original tool call to remember.
 * This plugin folds `todo/write` into a host-only projection with a step
 * counter and contributes a short `todo:current` runtime context whose text
 * changes as the state changes.
 *
 * Extension points used: ctx.sessionProjections.register (derived session
 * state) and ctx.systemPrompt.context (dynamic model context). No tool schema
 * or system prompt text is changed.
 */

export const name = 'dsh-todo-context'
export const inject = ['systemPrompt', 'sessionProjections']

const DEFAULT_STALE_AFTER_STEPS = 10

/** Fold one committed session event into the plugin's host-only state. */
function foldTodoContext(state, event) {
  if (event.type === 'todo/write') {
    return { todos: event.data.todos, stepsSinceWrite: 0 }
  }
  // tool-todo's own `todos` projection clears on turn/start; mirror it so a
  // stale plan from a previous turn is not re-presented to the model.
  if (event.type === 'turn/start') return state === null ? state : null
  if (event.type === 'step/start' && state !== null) {
    return { ...state, stepsSinceWrite: state.stepsSinceWrite + 1 }
  }
  return state
}

/** Render the short context line; '' removes the contribution. */
function todoContextText(state, staleAfterSteps) {
  if (state === null || state === undefined) return ''
  const todos = state.todos
  if (!Array.isArray(todos) || todos.length === 0) return ''

  let pending = 0
  let inProgress = 0
  let completed = 0
  const active = []
  for (const item of todos) {
    if (item.status === 'in_progress') {
      inProgress++
      active.push(String(item.content ?? ''))
    } else if (item.status === 'completed') {
      completed++
    } else {
      pending++
    }
  }

  let text = `Current todo list (session state): ${completed} completed, ${inProgress} in progress, ${pending} pending.`
  if (active.length > 0) {
    text += ` in_progress: ${active.map(content => JSON.stringify(content)).join(', ')}.`
  } else if (pending > 0) {
    text += ' No task is in_progress.'
  }
  if ((inProgress > 0 || pending > 0) && state.stepsSinceWrite >= staleAfterSteps) {
    text += ` The todo list has not been updated for ${state.stepsSinceWrite} steps.`
    text += ' If a task is finished, call todo_write now: mark it completed and set the next task in_progress.'
  }
  return text
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ staleAfterSteps?: number }} [config]
 */
export async function apply(ctx, config = {}) {
  const requested = config?.staleAfterSteps
  const staleAfterSteps = Number.isInteger(requested) && requested > 0
    ? requested
    : DEFAULT_STALE_AFTER_STEPS

  const todoContext = await ctx.sessionProjections.register({
    key: 'todoContext',
    // Plain state: no wire block, so this projection stays host-only.
    stateSchema: { parse: value => value },
    stateVersion: 1,
    init: () => null,
    apply: foldTodoContext,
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
        return todoContextText(todoContext.stateOf(context.agent.session), staleAfterSteps)
      } catch {
        // A malfunctioning context contribution must not break a model request.
        return ''
      }
    },
  })
}

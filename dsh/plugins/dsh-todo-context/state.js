/**
 * Session-scoped todo ledger: its initial value, fold and checkpoint validation.
 *
 * State is owned per Session by the session-projection cell; `turn/start`
 * resets the whole ledger. Invalid same-version persisted state reports a
 * diagnostic via `onInvalid` and throws so SessionProjectionCache discards the
 * corrupted cache row and replays the session log from seq 0.
 */

import { isTodoItem } from './audit.js'

export const TODO_STATE_VERSION = 5

/** Message source kind that marks the turn-stopping guard's own steer. */
export const GUARD_SOURCE_KIND = 'dsh-todo-context'

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** The initial ledger for a fresh session or a new turn. */
export function initialTodoState() {
  return { todos: [], stepsSinceWrite: 0, guardFired: false, writeSeq: 0 }
}

function todoStateProblem(value) {
  if (!isPlainObject(value)) return 'state must be an object'
  if (!Array.isArray(value.todos)) return 'todos must be an array'
  if (!value.todos.every(isTodoItem)) return 'todos items must have string content and a valid status'
  if (!Number.isInteger(value.stepsSinceWrite) || value.stepsSinceWrite < 0) return 'stepsSinceWrite must be a non-negative integer'
  if (!Number.isInteger(value.writeSeq) || value.writeSeq < 0) return 'writeSeq must be a non-negative integer'
  if (typeof value.guardFired !== 'boolean') return 'guardFired must be a boolean'
  return null
}

/**
 * Validate one persisted state; invalid same-version shapes notify `onInvalid`
 * and throw so the host projection cache discards the corrupted row and
 * replays from seq 0.
 */
export function parseTodoState(
  value,
  onInvalid = problem => console.warn(`dsh-todo-context: invalid todo state (${problem}); discarding corrupted cache row.`),
) {
  const problem = todoStateProblem(value)
  if (problem === null) return value
  onInvalid(problem)
  throw new Error(`dsh-todo-context: invalid todo state (${problem})`)
}

/** Fold one committed session event into the session's todo ledger. */
export function foldTodoContext(state, event) {
  const current = state === null || state === undefined ? initialTodoState() : state
  if (event.type === 'todo/write') {
    const todos = Array.isArray(event.data?.todos) ? event.data.todos : []
    return {
      ...current,
      todos,
      stepsSinceWrite: 0,
      writeSeq: current.writeSeq + 1,
    }
  }
  if (event.type === 'turn/start') return initialTodoState()
  if (event.type === 'step/start') return { ...current, stepsSinceWrite: current.stepsSinceWrite + 1 }
  if (event.type === 'agent/inbox/spliced' && current.guardFired !== true) {
    const inserted = Array.isArray(event.data?.inserted) ? event.data.inserted : []
    if (inserted.some(message => message?.source?.kind === GUARD_SOURCE_KIND)) {
      return { ...current, guardFired: true }
    }
  }
  return state
}

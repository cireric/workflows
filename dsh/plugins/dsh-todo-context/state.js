/**
 * Session-scoped todo ledger: its initial value, fold and checkpoint read-back.
 *
 * State is owned per Session by the session-projection cell; `turn/start`
 * resets the whole ledger. Bad persisted state is never migrated: it reads
 * back as the empty state and is reported through `onInvalid`.
 */

import { auditTodoWrite, isTodoItem } from './audit.js'

export const TODO_STATE_VERSION = 4

/** Message source kind that marks the turn-stopping guard's own steer. */
export const GUARD_SOURCE_KIND = 'dsh-todo-context'

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isStringArray(value) {
  return Array.isArray(value) && value.every(entry => typeof entry === 'string')
}

function auditViolationProblem(entry) {
  if (!isPlainObject(entry)) return 'violation must be an object'
  if (typeof entry.code !== 'string') return 'violation.code must be a string'
  if (!Number.isInteger(entry.count) || entry.count < 0) return 'violation.count must be a non-negative integer'
  if (!isStringArray(entry.contents)) return 'violation.contents must be an array of strings'
  if (entry.problems !== undefined && !isStringArray(entry.problems)) return 'violation.problems must be an array of strings'
  return null
}

function violationListProblem(entries, label) {
  if (!Array.isArray(entries)) return `${label} must be an array`
  for (const entry of entries) {
    const problem = auditViolationProblem(entry)
    if (problem !== null) return `${label}: ${problem}`
  }
  return null
}

function lastWriteAuditProblem(audit) {
  if (audit === null) return null
  if (!isPlainObject(audit)) return 'lastWriteAudit must be null or an object'
  if (!Number.isInteger(audit.newlyCompleted) || audit.newlyCompleted < 0) return 'lastWriteAudit.newlyCompleted must be a non-negative integer'
  if (!Number.isInteger(audit.completedFromPending) || audit.completedFromPending < 0) return 'lastWriteAudit.completedFromPending must be a non-negative integer'
  const singleActive = violationListProblem(audit.singleActiveViolations, 'lastWriteAudit.singleActiveViolations')
  if (singleActive !== null) return singleActive
  return violationListProblem(audit.parallelSafeViolations, 'lastWriteAudit.parallelSafeViolations')
}

/** The initial ledger for a fresh session or a new turn. */
export function initialTodoState() {
  return { todos: [], stepsSinceWrite: 0, lastWriteAudit: null, guardFired: false, writeSeq: 0 }
}

function todoStateProblem(value) {
  if (!isPlainObject(value)) return 'state must be an object'
  if (!Array.isArray(value.todos)) return 'todos must be an array'
  if (!value.todos.every(isTodoItem)) return 'todos items must have string content and a valid status'
  if (!Number.isInteger(value.stepsSinceWrite) || value.stepsSinceWrite < 0) return 'stepsSinceWrite must be a non-negative integer'
  if (!Number.isInteger(value.writeSeq) || value.writeSeq < 0) return 'writeSeq must be a non-negative integer'
  if (typeof value.guardFired !== 'boolean') return 'guardFired must be a boolean'
  return lastWriteAuditProblem(value.lastWriteAudit)
}

/** Validate one persisted state; invalid or old-version shapes become the empty state. */
export function parseTodoState(value, onInvalid = problem => console.warn(`dsh-todo-context: invalid todo state (${problem}); using the empty state`)) {
  const problem = todoStateProblem(value)
  if (problem === null) return value
  onInvalid(problem)
  return initialTodoState()
}

/** Fold one committed session event into the session's todo ledger. */
export function foldTodoContext(state, event) {
  const current = state === null || state === undefined ? initialTodoState() : state
  if (event.type === 'todo/write') {
    const todos = Array.isArray(event.data?.todos) ? event.data.todos : []
    const singleActive = auditTodoWrite(current.todos, todos).details
    const parallelSafe = auditTodoWrite(current.todos, todos, { parallel: true }).details
    return {
      ...current,
      todos,
      stepsSinceWrite: 0,
      // Policy-neutral ledger view: keep both audits so a write allowed by one
      // policy is never mislabeled as a violation under another policy.
      lastWriteAudit: {
        newlyCompleted: singleActive.newlyCompleted,
        completedFromPending: singleActive.completedFromPending,
        singleActiveViolations: singleActive.violations,
        parallelSafeViolations: parallelSafe.violations,
      },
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

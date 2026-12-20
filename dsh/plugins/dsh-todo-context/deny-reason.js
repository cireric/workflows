/**
 * Model-facing text for a denied todo_write.
 *
 * The rule sentence is keyed by the audit code (one entry per AUDIT_CODES
 * member), and every quoted content is flattened to one line, stripped of
 * control characters and truncated before it enters the text.
 */

import { AUDIT_CODES, auditTodoWrite, isTodoItem, todoContentKey } from './audit.js'

const MAX_CONTENT_CHARS = 80

export const TODO_DENY_TEXT = Object.freeze({
  [AUDIT_CODES.H1]: 'Only one item may be newly completed per write.',
  [AUDIT_CODES.H2]: 'A newly completed item must have been in_progress in the previous list.',
  [AUDIT_CODES.H3]: 'At most one item may be in_progress at a time.',
  [AUDIT_CODES.H4]: 'A completed item is immutable: it must remain with the same content and status.',
  [AUDIT_CODES.H5]: 'A first write cannot contain a completed item: a new turn starts from an empty list.',
  [AUDIT_CODES.STRUCTURE]: 'The todos argument must be an array of {content, status} items with a valid status.',
})

function denyTextFor(code) {
  const text = TODO_DENY_TEXT[code]
  if (text === undefined) throw new Error(`dsh-todo-context: missing deny text for audit code ${code}`)
  return text
}

/** JSON-quote a content value after flattening it to one safe line and truncating it. */
export function quoteTodoContent(value) {
  const flat = String(value)
    .replace(/\r\n?|\n|\u2028|\u2029/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
  const clipped = flat.length > MAX_CONTENT_CHARS ? `${flat.slice(0, MAX_CONTENT_CHARS)}…` : flat
  return JSON.stringify(clipped)
}

/** Counts only; malformed entries are ignored rather than throwing. */
export function tallyOf(todos) {
  let pending = 0
  let inProgress = 0
  let completed = 0
  for (const item of todos) {
    if (item?.status === 'in_progress') inProgress += 1
    else if (item?.status === 'completed') completed += 1
    else pending += 1
  }
  return { pending, inProgress, completed }
}

function cloneList(items) {
  return items.map(item => ({ content: todoContentKey(item), status: item.status }))
}

/**
 * A legal repaired form of the attempted list that auditTodoWrite accepts:
 * it re-inserts immutable completed items, cannot complete on a first write,
 * only completes an item that was in_progress, keeps one newly completed item
 * and one in_progress item. When the repair leaves no in_progress item and a
 * pending item exists, the first pending item is promoted to in_progress so
 * the suggestion follows the complete-current + set-next-in_progress path.
 * Falls back to the previous list (a legal no-op).
 */
export function legalNextWrite(prev, next, options = {}) {
  const previous = Array.isArray(prev) ? prev.filter(isTodoItem) : []
  if (!Array.isArray(next) || !next.every(isTodoItem)) return cloneList(previous)

  const prevStatus = new Map(previous.map(item => [todoContentKey(item), item.status]))
  const candidate = cloneList(next)
  const attemptedCompletions = candidate.filter(item => item.status === 'completed' && prevStatus.get(item.content) !== 'completed').length

  previous.forEach((item, index) => {
    if (item.status !== 'completed') return
    const content = todoContentKey(item)
    const present = candidate.find(entry => entry.content === content)
    if (present === undefined) candidate.splice(Math.min(index, candidate.length), 0, { content, status: 'completed' })
    else present.status = 'completed'
  })

  if (previous.length === 0) {
    for (const item of candidate) if (item.status === 'completed') item.status = 'pending'
  }

  for (const item of candidate) {
    if (item.status !== 'completed') continue
    const before = prevStatus.get(item.content)
    if (before !== 'completed' && before !== 'in_progress') item.status = 'pending'
  }

  const newlyCompleted = candidate.filter(item => item.status === 'completed' && prevStatus.get(item.content) !== 'completed')
  for (const item of newlyCompleted.slice(1)) item.status = prevStatus.get(item.content) ?? 'pending'

  // A plural completion only reaches here after earlier pending items piled up.
  // The attempted in_progress may point at a later item (the report in the
  // recorded incident): reset an attempted new in_progress so the first pending
  // item becomes the next actionable one below.
  if (attemptedCompletions > 1) {
    for (const item of candidate) {
      if (item.status === 'in_progress' && prevStatus.get(item.content) !== 'in_progress') item.status = 'pending'
    }
  }

  const inProgress = candidate.filter(item => item.status === 'in_progress')
  for (const item of inProgress.slice(1)) item.status = 'pending'

  if (inProgress.length === 0) {
    const pending = candidate.find(item => item.status === 'pending')
    if (pending !== undefined) pending.status = 'in_progress'
  }

  if (auditTodoWrite(prev, candidate, options).verdict !== 'deny') return candidate
  return cloneList(previous)
}

function currentSummary(prev) {
  const items = Array.isArray(prev) ? prev : []
  if (items.length === 0) return 'Current todo list: empty.'
  const { pending, inProgress, completed } = tallyOf(items)
  const list = items
    .map((item, index) => `${index + 1}. [${item?.status}] ${quoteTodoContent(item?.content ?? '')}`)
    .join('; ')
  return `Current todo list: ${completed} completed, ${inProgress} in_progress, ${pending} pending. ${list}`
}

function lineSafeJson(value) {
  return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

/** Render the reason for a denied todo_write from its audit verdict. */
export function todoDenyReason(prev, next, verdict, options = {}) {
  const violations = verdict.details.violations
  const lines = ['todo_write denied — this write was not applied.']
  for (const entry of violations) {
    const contents = entry.contents.map(quoteTodoContent).join(', ')
    lines.push(`- ${entry.code}: count=${entry.count}; contents=${contents} — ${denyTextFor(entry.code)}`)
    if (Array.isArray(entry.problems) && entry.problems.length > 0) {
      lines.push(`  problems: ${entry.problems.map(problem => quoteTodoContent(problem)).join(', ')}`)
    }
  }
  lines.push(currentSummary(prev))
  lines.push(`Legal next write (todo_write todos array): ${lineSafeJson(legalNextWrite(prev, next, options))}`)
  return lines.join('\n')
}

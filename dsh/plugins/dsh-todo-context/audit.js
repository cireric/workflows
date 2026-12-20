/**
 * Pure state-machine audit for one todo_write.
 *
 * `prev` is the last accepted list (null/undefined before a first write) and
 * `next` is the proposed whole-list replacement. Items are matched by their
 * trimmed `content` identity, never by array index, so reordering is legal
 * and a completed item may not be renamed, downgraded, or removed.
 */

export const AUDIT_CODES = Object.freeze({
  H1: 'H1_NEWLY_COMPLETED',
  H2: 'H2_COMPLETED_FROM_PENDING',
  H3: 'H3_IN_PROGRESS_LIMIT',
  H4: 'H4_COMPLETED_IMMUTABLE',
  H5: 'H5_FIRST_WRITE_COMPLETED',
  STRUCTURE: 'STRUCTURE_ERROR',
})

/** Primary-code priority when one write breaks several rules. */
export const AUDIT_PRIORITY = Object.freeze([
  AUDIT_CODES.H5,
  AUDIT_CODES.H1,
  AUDIT_CODES.H2,
  AUDIT_CODES.H3,
  AUDIT_CODES.H4,
  AUDIT_CODES.STRUCTURE,
])

const STATUSES = new Set(['pending', 'in_progress', 'completed'])

function todoProblem(item) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) return 'item must be an object'
  if (typeof item.content !== 'string') return 'content must be a string'
  if (!STATUSES.has(item.status)) return `status ${JSON.stringify(item.status)} is not pending|in_progress|completed`
  return null
}

export function isTodoItem(item) {
  return todoProblem(item) === null
}

export function todoContentKey(item) {
  return item.content.trim()
}

function sameTodos(previous, next) {
  if (previous.length !== next.length) return false
  return previous.every((item, index) => (
    todoContentKey(item) === todoContentKey(next[index]) && item.status === next[index].status
  ))
}

function violation(code, contents) {
  return { code, count: contents.length, contents }
}

/**
 * Audit one todo_write against its previous list.
 *
 * @param {Array<{content: string, status: string}> | null | undefined} prev
 * @param {unknown} next
 * @param {{ parallel?: boolean }} [options] when `parallel` is true, single-active
 *   rules H1 (one completion per write) and H3 (one in_progress) are relaxed
 * @returns {{ verdict: 'allow' | 'allow-noop', details: object } | { verdict: 'deny', code: string, details: object }}
 */
export function auditTodoWrite(prev, next, options = {}) {
  const parallel = options?.parallel === true
  const previous = Array.isArray(prev) ? prev.filter(isTodoItem) : []
  const nextIsArray = Array.isArray(next)
  const nextItems = nextIsArray ? next : []
  const validNext = nextItems.filter(isTodoItem)

  const previousStatus = new Map()
  for (const item of previous) previousStatus.set(todoContentKey(item), item.status)

  const newlyCompletedContents = []
  const completedFromPendingContents = []
  for (const item of validNext) {
    if (item.status !== 'completed') continue
    const before = previousStatus.get(todoContentKey(item))
    if (before === 'completed') continue
    newlyCompletedContents.push(todoContentKey(item))
    if (before !== 'in_progress') completedFromPendingContents.push(todoContentKey(item))
  }

  const inProgressContents = validNext
    .filter(item => item.status === 'in_progress')
    .map(todoContentKey)

  const changedCompletedContents = []
  if (nextIsArray) {
    const nextByContent = new Map(validNext.map(item => [todoContentKey(item), item]))
    for (const item of previous) {
      if (item.status !== 'completed') continue
      const after = nextByContent.get(todoContentKey(item))
      if (after === undefined || after.status !== 'completed') changedCompletedContents.push(todoContentKey(item))
    }
  }

  const firstWriteCompletedContents = previous.length === 0
    ? validNext.filter(item => item.status === 'completed').map(todoContentKey)
    : []

  const structureProblems = []
  const structureContents = []
  if (!nextIsArray) {
    structureProblems.push('todos must be an array')
    structureContents.push('<todos is not an array>')
  } else {
    nextItems.forEach((item, index) => {
      const problem = todoProblem(item)
      if (problem === null) return
      structureProblems.push(`item ${index + 1}: ${problem}`)
      structureContents.push(typeof item?.content === 'string' ? item.content : JSON.stringify(item) ?? String(item))
    })
  }

  const violations = [
    ...(firstWriteCompletedContents.length > 0 ? [violation(AUDIT_CODES.H5, firstWriteCompletedContents)] : []),
    ...(!parallel && newlyCompletedContents.length > 1 ? [violation(AUDIT_CODES.H1, newlyCompletedContents)] : []),
    ...(completedFromPendingContents.length > 0 ? [violation(AUDIT_CODES.H2, completedFromPendingContents)] : []),
    ...(!parallel && inProgressContents.length > 1 ? [violation(AUDIT_CODES.H3, inProgressContents)] : []),
    ...(changedCompletedContents.length > 0 ? [violation(AUDIT_CODES.H4, changedCompletedContents)] : []),
    ...(structureProblems.length > 0 ? [{ ...violation(AUDIT_CODES.STRUCTURE, structureContents), problems: structureProblems }] : []),
  ]
  violations.sort((a, b) => AUDIT_PRIORITY.indexOf(a.code) - AUDIT_PRIORITY.indexOf(b.code))

  const details = {
    newlyCompleted: newlyCompletedContents.length,
    completedFromPending: completedFromPendingContents.length,
    violations,
  }
  if (violations.length > 0) return { verdict: 'deny', code: violations[0].code, details }
  if (sameTodos(previous, validNext)) return { verdict: 'allow-noop', details }
  return { verdict: 'allow', details }
}

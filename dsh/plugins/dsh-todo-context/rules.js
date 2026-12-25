/**
 * Single source of truth for todo discipline rules, audit codes, priority,
 * deny texts, contract texts and legal example inputs (REQUIREMENTS.md Appendix A).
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

/** Appendix A.1: machine-checkable rules ordered by AUDIT_PRIORITY. */
export const AUDIT_RULES = Object.freeze([
  Object.freeze({
    code: AUDIT_CODES.H5,
    strategies: Object.freeze(['single-active', 'parallel-safe']),
    contractText: 'A first write cannot contain `completed`.',
    denyText: 'A first write cannot contain a completed item: a new turn starts from an empty list.',
  }),
  Object.freeze({
    code: AUDIT_CODES.H1,
    strategies: Object.freeze(['single-active']),
    contractText: 'At most one item may become `completed` per write.',
    denyText: 'Only one item may be newly completed per write.',
  }),
  Object.freeze({
    code: AUDIT_CODES.H2,
    strategies: Object.freeze(['single-active', 'parallel-safe']),
    contractText: 'Only an item that was `in_progress` may become `completed`.',
    denyText: 'A newly completed item must have been in_progress in the previous list.',
  }),
  Object.freeze({
    code: AUDIT_CODES.H3,
    strategies: Object.freeze(['single-active']),
    contractText: 'At most one item may be `in_progress` at a time.',
    denyText: 'At most one item may be in_progress at a time.',
  }),
  Object.freeze({
    code: AUDIT_CODES.H4,
    strategies: Object.freeze(['single-active', 'parallel-safe']),
    contractText: 'Completed items are immutable: same content, same status.',
    denyText: 'A completed item is immutable: it must remain with the same content and status.',
  }),
  Object.freeze({
    code: AUDIT_CODES.STRUCTURE,
    strategies: Object.freeze(['single-active', 'parallel-safe']),
    contractText: null,
    denyText: 'The todos argument must be an array of {content, status} items with a valid status.',
  }),
])

/** Appendix A.2: model-facing advisory rules (not machine-checkable). */
export const ADVISORY_RULES = Object.freeze([
  Object.freeze({
    id: 'unverified',
    singleActive: 'Mark an item `completed` only with verification evidence (command output, test result, diff, file:line); while still working on it, keep it `in_progress`, and if blocked or stopping for the turn without verification, return it to `pending` and state what is missing.',
    parallelSafe: 'Mark an item `completed` only with verification evidence (command output, test result, diff, file:line); while still working on it, keep it `in_progress`, and if blocked or stopping for the turn without verification, return it to `pending` and state what is missing.',
  }),
  Object.freeze({
    id: 'no-bulk-clear',
    singleActive: 'Do not mark items `completed` in bulk just to clear the list; at most one item may become `completed` per write.',
    parallelSafe: 'Do not mark items `completed` in bulk just to clear the list; one write may complete several items only when the same verification already proved them.',
  }),
  Object.freeze({
    id: 'parallel-active-scope',
    singleActive: null,
    parallelSafe: 'Several items may be `in_progress` at once only while those tasks are actively being worked on or verified; do not move a `pending` task to `in_progress` before you start it.',
  }),
  Object.freeze({
    id: 'close-verified-promptly',
    singleActive: 'When an item has verification evidence, mark it `completed` in the next `todo_write`; do not keep verified items open just to batch them later.',
    parallelSafe: 'When an item has verification evidence, mark it `completed` in the next `todo_write`; do not keep verified items open just to batch them later.',
  }),
  Object.freeze({
    id: 'add-and-adjust',
    singleActive: 'Add new items as `pending` at any time; reword or delete `pending` or `in_progress` items when scope changes.',
    parallelSafe: 'Add new items as `pending` at any time; reword or delete `pending` or `in_progress` items when scope changes.',
  }),
  Object.freeze({
    id: 'name-unfinished',
    singleActive: 'Before the final answer, re-read the list: no item may remain `in_progress`; return any blocked or unfinished item to `pending` and name every `pending` item you did not finish.',
    parallelSafe: 'Before the final answer, re-read the list: unless a background task or subagent is still actively running, no item may remain `in_progress`; return any stopped or blocked item to `pending`, name any unfinished item, and do not claim it is done.',
  }),
])

/** Deny sentence keyed by audit code, derived from AUDIT_RULES. */
export const TODO_DENY_TEXT = Object.freeze(
  Object.fromEntries(AUDIT_RULES.map(rule => [rule.code, rule.denyText])),
)

function contractRulesFor(strategy) {
  return Object.freeze(
    AUDIT_RULES
      .filter(rule => rule.strategies.includes(strategy) && rule.contractText !== null)
      .map(rule => Object.freeze({ code: rule.code, text: rule.contractText })),
  )
}

/** Machine-checkable contract rules for single-active mode. */
export const TODO_CONTRACT_RULES = contractRulesFor('single-active')

/** Machine-checkable contract rules for parallel-safe mode. */
export const TODO_PARALLEL_CONTRACT_RULES = contractRulesFor('parallel-safe')

/** JSON-serialize a value with U+2028/U+2029 escaped so output stays single-line. */
export function lineSafeJson(value) {
  return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

/** Format a complete `todo_write` argument object (`{"todos":[...]}`). */
export function formatTodoWriteInput(todos) {
  return lineSafeJson({ todos })
}

/** Legal first `todo_write` argument for single-active mode. */
export const TODO_CONTRACT_EXAMPLE = Object.freeze({
  todos: Object.freeze([
    Object.freeze({ content: 'run the test suite', status: 'in_progress' }),
    Object.freeze({ content: 'fix the failing test', status: 'pending' }),
  ]),
})

/** Legal first `todo_write` argument for parallel-safe mode. */
export const TODO_PARALLEL_CONTRACT_EXAMPLE = Object.freeze({
  todos: Object.freeze([
    Object.freeze({ content: 'implement the parser', status: 'in_progress' }),
    Object.freeze({ content: 'implement the report', status: 'in_progress' }),
    Object.freeze({ content: 'run integration tests', status: 'pending' }),
  ]),
})

/**
 * Derive the model-facing contract section text for the given discipline mode.
 * @param {'single-active' | 'parallel-safe'} mode
 * @returns {string}
 */
export function buildTodoContractText(mode) {
  const isParallel = mode === 'parallel-safe'
  const heading = isParallel
    ? '## Todo discipline (todo_write, parallel work)'
    : '## Todo discipline (todo_write)'
  const intro = 'Use `todo_write` for multi-step work only: aim for 3–8 independently verifiable items, one observable outcome each — that range is guidance, not a limit. '
    + 'Each call replaces the whole list: always send every item. '
    + 'The list is turn-scoped: a new turn starts from an empty list — do not re-submit the list from a previous turn. '
    + 'Follow active mode instructions (such as plan mode) first. '
    + 'These rules are model discipline (not host-enforced unless plugin `audit` is explicitly enabled), and verification evidence is not machine-checked.'
  const machineRules = (isParallel ? TODO_PARALLEL_CONTRACT_RULES : TODO_CONTRACT_RULES)
    .map(rule => `- ${rule.text}`)
  const advisoryKey = isParallel ? 'parallelSafe' : 'singleActive'
  const advisoryLines = ADVISORY_RULES
    .filter(rule => rule[advisoryKey] !== null)
    .map(rule => `- ${rule[advisoryKey]}`)
  const example = isParallel ? TODO_PARALLEL_CONTRACT_EXAMPLE : TODO_CONTRACT_EXAMPLE
  return [
    heading,
    '',
    intro,
    ...machineRules,
    ...advisoryLines,
    `- Example \`todo_write\` argument: ${formatTodoWriteInput(example.todos)}`,
  ].join('\n')
}

export const TODO_CONTRACT_TEXT = buildTodoContractText('single-active')
export const TODO_PARALLEL_CONTRACT_TEXT = buildTodoContractText('parallel-safe')

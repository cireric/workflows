// Canonical replay fixtures for session-cd055c66 turn 1: 138 step/start events
// and todo_write attempts at steps 2, 12, 22 and 137 (seq 31, 122, 209, 1026).

const REPLAY_CONTENTS = [
  'STEP 0: repo + registry + version/tag + tree + install URL metadata',
  'Clone repo to mktemp and inventory files',
  'Sections 1-9: provenance, license, issues, artifacts, history, CI',
  'Sections 10-23: code behavior + DSH capability surfaces + deps',
  'Sections 24-25: docs consistency, closed-source check',
  'Write final audit report with verdict',
]
const replay = statuses => REPLAY_CONTENTS.map((content, index) => ({ content, status: statuses[index] }))

export const REPLAY_INITIAL = replay(['in_progress', 'pending', 'pending', 'pending', 'pending', 'pending'])
export const REPLAY_SEQ122 = replay(['in_progress', 'in_progress', 'pending', 'pending', 'pending', 'pending'])
export const REPLAY_SEQ209 = replay(['completed', 'completed', 'in_progress', 'in_progress', 'pending', 'pending'])
export const REPLAY_SEQ1026 = replay(['completed', 'completed', 'completed', 'completed', 'completed', 'completed'])

export const TURN_1_STEPS = 138
export const TURN_1_ATTEMPTS = [
  { step: 2, todos: REPLAY_INITIAL },
  { step: 12, todos: REPLAY_SEQ122 },
  { step: 22, todos: REPLAY_SEQ209 },
  { step: 137, todos: REPLAY_SEQ1026 },
]

export const LEGAL_CHAIN = [
  [{ content: 'alpha', status: 'in_progress' }, { content: 'beta', status: 'pending' }, { content: 'gamma', status: 'pending' }],
  [{ content: 'alpha', status: 'completed' }, { content: 'beta', status: 'in_progress' }, { content: 'gamma', status: 'pending' }],
  [{ content: 'alpha', status: 'completed' }, { content: 'beta', status: 'completed' }, { content: 'gamma', status: 'in_progress' }],
  [{ content: 'alpha', status: 'completed' }, { content: 'beta', status: 'completed' }, { content: 'gamma', status: 'completed' }],
]

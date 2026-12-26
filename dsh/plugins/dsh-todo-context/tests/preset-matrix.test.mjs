import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

function locatePresetDir(env = process.env, home = homedir()) {
  const candidates = []
  if (env.DSH_HARNESS_ROOT) candidates.push(path.join(env.DSH_HARNESS_ROOT, 'packages', 'bundle', 'web-app', 'presets'))
  if (env.DSH_HOME) candidates.push(path.join(env.DSH_HOME, 'dsh-harness', 'packages', 'bundle', 'web-app', 'presets'))
  candidates.push(path.join(home, '.dsh', 'dsh-harness', 'packages', 'bundle', 'web-app', 'presets'))
  candidates.push(path.join(home, '.dsh', 'profiles', 'node_modules', '@deepseek-ai', 'dsh-web-app', 'presets'))
  return candidates.find(dir => existsSync(path.join(dir, 'standard.patch.yml')))
}

const presetDir = locatePresetDir()
const skip = presetDir === undefined ? 'host web-app preset files unavailable' : false

test('plugin patch leaves host preset and tool-todo policy untouched and opts into parallel-safe', async () => {
  const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const active = patch.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n')
  assert.doesNotMatch(active, /allowParallelInProgress/)
  assert.doesNotMatch(active, /^\s*- id: (?:tool-todo|preset-standard)\s*$/m)
  assert.match(active, /- id: dsh-todo-context/)
  assert.match(active, /staleAfterSteps: 10/)
  assert.match(active, /parallelPolicy: parallel-safe/)
  assert.match(active, /audit: false/)
  assert.match(active, /guard: false/)
})

function assertReminderNotEnabled(presetText, label) {
  assert.doesNotMatch(presetText, /reminder:\s*\n\s*enabled:\s*true/, `${label} must not enable tool-todo built-in reminder alongside dsh-todo-context`)
}

test('static host preset matrix keeps all shipped todo presets parallel and leaves built-in reminder disabled', { skip }, async () => {
  const [standard, ptc, cordis, minimal] = await Promise.all([
    readFile(path.join(presetDir, 'standard.patch.yml'), 'utf8'),
    readFile(path.join(presetDir, 'ptc.patch.yml'), 'utf8'),
    readFile(path.join(presetDir, 'cordis.patch.yml'), 'utf8'),
    readFile(path.join(presetDir, 'minimal.patch.yml'), 'utf8'),
  ])
  assert.match(standard, /allowParallelInProgress: true/)
  assert.match(ptc, /allowParallelInProgress: true/)
  assert.match(cordis, /allowParallelInProgress: true/)
  assert.doesNotMatch(minimal, /tool-todo/)
  assertReminderNotEnabled(standard, 'standard')
  assertReminderNotEnabled(ptc, 'ptc')
  assertReminderNotEnabled(cordis, 'cordis')

  const opsCandidates = [
    process.env.DSH_OPS_PRESET_FILE,
    path.join(homedir(), '.dsh', 'profiles', 'web', 'node_modules', 'dsh-ops', 'presets', 'ops-ptc.patch.yml'),
  ].filter(Boolean)
  const opsFile = opsCandidates.find(candidate => existsSync(candidate))
  if (opsFile) {
    const ops = await readFile(opsFile, 'utf8')
    assert.match(ops, /allowParallelInProgress: true/)
    assertReminderNotEnabled(ops, 'ops-ptc')
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type LaunchOptions } from 'playwright-core'
import { BrowserManager } from '../src/browser/manager.ts'
import { testConfig } from './helpers.ts'

const root = fileURLToPath(new URL('..', import.meta.url))

test('SKILL.md does not hardcode project or install paths', async () => {
  const text = await readFile(join(root, 'SKILL.md'), 'utf8')
  for (const token of ['Project/tests', 'llm-wiki', '_inbox', '.agents/skills', 'catalog/', 'wiki/', 'logs/']) {
    assert.equal(text.includes(token), false, `SKILL.md must not contain ${token}`)
  }
})

test('code has no hardcoded output default and the bin entrypoint is executable', async () => {
  const paths = await readFile(join(root, 'src/paths.ts'), 'utf8')
  assert.doesNotMatch(paths, /DEFAULT_OUTPUT|Project\/tests|llm-wiki|_inbox/)
  const schema = await readFile(join(root, 'src/config/schema.ts'), 'utf8')
  assert.doesNotMatch(schema, /Project\/tests|llm-wiki|_inbox/)
  await access(join(root, 'bin/url2md'), constants.X_OK)
  const bin = await readFile(join(root, 'bin/url2md'), 'utf8')
  assert.match(bin, /src\/cli\.ts/)
})

test('browser requests sandboxing and never falls back after launch failure', async (t) => {
  const launch = t.mock.method(chromium, 'launch', async (options: LaunchOptions) => {
    assert.equal(options.chromiumSandbox, true)
    assert.ok(!options.args?.includes('--no-sandbox'))
    throw new Error('sandbox unavailable')
  })
  await assert.rejects(new BrowserManager(testConfig()).start(), /sandbox unavailable/)
  assert.equal(launch.mock.callCount(), 1)
})

test('skill-level evals file is valid and covers core scenarios', async () => {
  const raw = await readFile(join(root, 'evals/evals.json'), 'utf8')
  type Scenario = { id: number; prompt: string; expected_output: string; expectations: string[] }
  const data = JSON.parse(raw) as { skill_name: string; evals: Scenario[] }
  assert.equal(data.skill_name, 'url2md')
  const ids = new Set(data.evals.map(item => item.id))
  assert.equal(ids.size, data.evals.length)
  for (let id = 1; id <= 13; id++) assert.ok(ids.has(id), `missing scenario ${id}`)
  for (const item of data.evals) {
    assert.ok(item.prompt.trim() && item.expected_output.trim())
    assert.ok(item.expectations.length && item.expectations.every(value => value.trim()))
  }
  assert.ok(data.evals.some((item) => item.prompt.includes('知乎')))
  assert.ok(data.evals.some((item) => item.prompt.includes('微信')))
})

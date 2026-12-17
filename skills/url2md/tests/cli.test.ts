import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { findChromePath } from '../src/browser/manager.ts'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const execFileAsync = promisify(execFile)
const hasChrome = Boolean(findChromePath())

test('CLI preflight reports ready', { skip: !hasChrome }, () => {
  const output = execFileSync(process.execPath, ['src/cli.ts', '--config', 'config.sample.yaml', '--preflight'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.match(output, /PREFLIGHT OK/)
})

test('CLI help lists the main flags', () => {
  const output = execFileSync(process.execPath, ['src/cli.ts', '--help'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.match(output, /--output/)
  assert.match(output, /--download-images/)
  assert.match(output, /--no-download-images/)
})

test('CLI config failures use the errors array', async () => {
  await assert.rejects(
    execFileAsync(process.execPath, ['src/cli.ts', '--config', '/tmp/url2md-no-such-config.yaml'], {
      cwd: root,
      encoding: 'utf8',
    }),
    (error: unknown) => {
      const failure = error as { code?: number; stdout?: string }
      assert.equal(failure.code, 2)
      const result = JSON.parse(failure.stdout ?? '{}') as { status: string; errors: string[] }
      assert.equal(result.status, 'failed')
      assert.ok(Array.isArray(result.errors))
      return true
    },
  )
})

test('unknown CLI options return a JSON error instead of a stack trace', async () => {
  await assert.rejects(
    execFileAsync(process.execPath, ['src/cli.ts', '--bogus'], {
      cwd: root,
      encoding: 'utf8',
    }),
    (error: unknown) => {
      const failure = error as { code?: number; stdout?: string; stderr?: string }
      assert.equal(failure.code, 2)
      const result = JSON.parse(failure.stdout ?? '{}') as { status: string; errors: string[] }
      assert.equal(result.status, 'failed')
      assert.match(result.errors[0] ?? '', /bogus|unknown/i)
      assert.doesNotMatch(failure.stderr ?? '', /ERR_PARSE_ARGS_UNKNOWN_OPTION/)
      return true
    },
  )
})

test('CLI diagnostics redact URL parameters on both output streams', async () => {
  await assert.rejects(
    execFileAsync(process.execPath, ['src/cli.ts', '--https://example.org/a?token=TEST_ONLY'], { cwd: root }),
    (error: unknown) => {
      const failure = error as { stdout: string; stderr: string }
      assert.equal(JSON.parse(failure.stdout).status, 'failed')
      assert.doesNotMatch(failure.stdout + failure.stderr, /TEST_ONLY/)
      return true
    },
  )
})

test('image download flags are mutually exclusive', async () => {
  await assert.rejects(
    execFileAsync(process.execPath, ['src/cli.ts', '--download-images', '--no-download-images'], {
      cwd: root,
      encoding: 'utf8',
    }),
    (error: unknown) => {
      const failure = error as { code?: number; stdout?: string }
      assert.equal(failure.code, 2)
      const result = JSON.parse(failure.stdout ?? '{}') as { errors: string[] }
      assert.match(result.errors[0] ?? '', /mutually exclusive/)
      return true
    },
  )
})

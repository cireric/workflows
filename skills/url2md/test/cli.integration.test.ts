import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { promisify } from 'node:util'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findChromePath } from '../src/browser/manager.ts'

const execFileAsync = promisify(execFile)
const root = fileURLToPath(new URL('..', import.meta.url))
const bin = join(root, 'bin/url2md')
const skip = !findChromePath()
let server: Server
let articleUrl = ''

before(async () => {
  server = createServer((request, response) => {
    if (request.url === '/404') {
      response.statusCode = 404
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end('<article><h1>Not Found</h1><p>Missing.</p></article>')
      return
    }
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(
      '<!doctype html><html><head><title>Local Test Article</title></head><body><article><h1>Local Test Article</h1><p>Hello <strong>world</strong>.</p></article></body></html>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('test server did not bind')
  articleUrl = `http://127.0.0.1:${address.port}/post`
})

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

async function makeConfig(dir: string, outputDir: string): Promise<string> {
  const path = join(dir, 'config.yaml')
  await writeFile(path, `output_dir: ${JSON.stringify(outputDir)}\n`, 'utf8')
  return path
}

test('bin/url2md resolves the skill and uses config output_dir from any cwd', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-cli-config-'))
  try {
    const cwd = join(dir, 'cwd')
    const outputDir = join(dir, 'configured-output')
    await mkdir(cwd)
    const config = await makeConfig(dir, outputDir)
    const { stdout } = await execFileAsync(bin, [articleUrl, '--config', config], {
      cwd,
      timeout: 120_000,
    })
    const result = JSON.parse(stdout) as { status: string; files: string[] }
    assert.equal(result.status, 'ok')
    assert.equal(result.files.length, 1)
    assert.ok(result.files[0]?.startsWith(outputDir))
    assert.deepEqual(JSON.parse(stdout).items, [{ url: articleUrl, outcome: 'saved', path: result.files[0],
      fidelity: 'partial', warnings: ['missing_author', 'missing_date'] }])
    const again = JSON.parse((await execFileAsync(bin, [articleUrl, '--config', config], { cwd })).stdout)
    assert.equal(again.status, 'duplicate')
    assert.deepEqual(again.items, [{ url: articleUrl, outcome: 'duplicate', path: result.files[0] }])
    const article = await readFile(result.files[0]!, 'utf8')
    assert.match(article, /^title: "Local Test Article"/m)
    assert.match(article, /Hello \*\*world\*\*\./)
    assert.doesNotMatch(article, /<article>/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('--output overrides config output_dir', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-cli-override-'))
  try {
    const configured = join(dir, 'configured-output')
    const override = join(dir, 'override-output')
    const config = await makeConfig(dir, configured)
    const { stdout } = await execFileAsync(bin, [articleUrl, '--config', config, '--output', override], {
      cwd: dir,
      timeout: 120_000,
    })
    const result = JSON.parse(stdout) as { status: string; files: string[] }
    assert.equal(result.status, 'ok')
    assert.equal(result.files.length, 1)
    assert.ok(result.files[0]?.startsWith(override))
    await assert.rejects(access(configured, constants.F_OK))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('partial status exits non-zero and keeps the errors array', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-cli-partial-'))
  try {
    const origin = new URL(articleUrl).origin
    await assert.rejects(
      execFileAsync(bin, [`${origin}/404`, articleUrl, '--config', await makeConfig(dir, dir)], {
        cwd: dir,
        timeout: 120_000,
      }),
      (error: unknown) => {
        const failure = error as { code?: number; stdout?: string }
        assert.equal(failure.code, 1)
        const result = JSON.parse(failure.stdout ?? '{}') as {
          status: string
          files: string[]
          errors: string[]
          items: { outcome: string }[]
        }
        assert.deepEqual(result.items.map(item => item.outcome), ['failed', 'saved'])
        assert.equal(result.status, 'partial')
        assert.equal(result.files.length, 1)
        assert.equal(result.errors.length, 1)
        assert.match(result.errors[0] ?? '', /HTTP 404/)
        return true
      },
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

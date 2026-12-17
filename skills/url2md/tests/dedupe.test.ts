import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildExistingIndex, findExisting } from '../src/output/dedupe.ts'
import { crawlUrls } from '../src/app.ts'
import { BrowserManager } from '../src/browser/manager.ts'
import { testConfig } from './helpers.ts'

test('indexes only closed YAML headers and never launches Chrome for duplicates', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-headers-'))
  try {
    const existing = join(dir, 'archive.md')
    const url = 'https://example.org/old'
    await writeFile(existing, `\ufeff---\r\nsource_url: '${url}' # old\r\n---\r\n${'a'.repeat(500_000)}`)
    const fake = 'source_url: https://example.org/not-archived\n'
    await writeFile(join(dir, 'body.md'), `---\n---\n${fake}---\n`)
    await writeFile(join(dir, 'code.md'), '```yaml\n' + fake + '```')
    await writeFile(join(dir, 'unclosed.md'), '---\n' + fake)
    await writeFile(join(dir, 'broken.md'), '---\n' + fake + 'title: [\n---\n')
    assert.deepEqual(await buildExistingIndex(dir), new Map([[url, existing]]))
    const start = t.mock.method(BrowserManager.prototype, 'start', async () => assert.fail('unexpected browser'))
    const result = await crawlUrls([url, url + '?utm_source=new'], testConfig(), { outputDir: dir })
    assert.equal(start.mock.callCount(), 0)
    assert.equal(result.status, 'duplicate')
    assert.equal(result.items.length, 2)
    await assert.rejects(buildExistingIndex(existing), { code: 'ENOTDIR' })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('builds a normalized source-url index and finds existing files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-dedupe-'))
  try {
    const file = join(dir, 'existing.md')
    await writeFile(
      file,
      '---\ntitle: "Existing"\nsource_url: "https://example.com/post?utm_source=old"\n---\n\n# Existing\n',
    )
    const index = await buildExistingIndex(dir)
    assert.equal(index.get('https://example.com/post'), file)
    assert.equal(await findExisting(dir, 'https://example.com/post?utm_source=new'), file)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

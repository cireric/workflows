import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixture } from '../evals/fixture.ts'
import { crawlUrls } from '../src/app.ts'
import { BrowserManager, findChromePath } from '../src/browser/manager.ts'
import { buildExistingIndex } from '../src/output/dedupe.ts'
import { downloadImages } from '../src/output/images.ts'
import { writeArticle } from '../src/output/writer.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'
import { normalizeUrl } from '../src/url.ts'
import { testConfig } from './helpers.ts'

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-boundary-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

const url = 'https://offline.test/article'
const article = { title: 'Title', author: 'A', date: '2026-01-02', url, images: [] }
const config = testConfig({ delay: 0, delay_jitter: 0 })
const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }

test('final document removes secrets from code, DOM fragments, metadata and raw HTML tables', async t => {
  const dir = await workspace(t)
  const signed = `${url}?token=FAKE_SECRET`
  const nested = `${url}?next=${encodeURIComponent(signed)}`
  const result = await writeArticle({ ...article, url: nested, title: signed, author: nested,
    contentHtml: `<p><code>${signed}</code></p><pre>${signed}</pre><pre><code>  ${signed}</code></pre>
      <p>${url}?<b>token=FAKE_SECRET</b></p><a href="${nested}">go</a>
      <table><tr><td data-url="${signed}"><ul><li>List</li></ul>
      <img data-src="${signed}" srcset="${signed} 1x" alt="picture"></td></tr></table>`,
  }, context, dir, { [signed]: 'images/photo.png' })
  assert.ok(result)
  const body = await readFile(result.path, 'utf8')
  assert.doesNotMatch(body + result.path, /FAKE|srcset|data-url/)
  assert.match(body, /images\/photo.png/)
  assert.ok(body.includes(`  ${url}\n`))
  assert.equal(result.fidelity, 'partial')
  assert.ok(result.warnings.includes('sensitive_url_redacted'))
})

test('lists, highlighted code and table expressions survive final serialization', async t => {
  const code = 'first\n```\n广告\n  last  '
  const result = await writeArticle({ ...article, contentHtml: `
    <div class="highlight-source-js"><pre><code>${code}</code></pre></div>
    <ul><li><pre>first\n广告\nlast</pre></li></ul><p><code>广告</code></p>
    <pre><div>one</div><div>  two</div></pre><table><tr><td><code>a || b</code></td></tr></table><p>After</p>`,
  }, context, await workspace(t))
  assert.ok(result)
  const doc = await readFile(result.path, 'utf8')
  assert.ok(doc.includes(['````js', code, '````'].join('\n')))
  assert.match(doc, /first\n +广告\n +last\n +```/)
  assert.ok(doc.includes('one\n  two'))
  assert.ok(doc.includes('a || b'))
  assert.match(doc, /After/)
  assert.equal(result.fidelity, 'full')
})

test('query and hash routes stay distinct; old large headers still dedupe during startup failure', async t => {
  const dir = await workspace(t)
  for (const key of ['?shareId=', '?ref=', '?from=', '#/post/']) {
    assert.notEqual(normalizeUrl(`${url}${key}1`), normalizeUrl(`${url}${key}2`))
  }
  const path = join(dir, 'old.md')
  await writeFile(path, `---\nsource_url: ${url}\nsummary: ${'a'.repeat(20000)}\n...\n`)
  assert.equal((await buildExistingIndex(dir)).get(url), path)
  const launches = t.mock.method(BrowserManager.prototype, 'start', async () => { throw Error('sandbox failed') })
  const result = await crawlUrls([`${url}/1`, url, `${url}/2`], config, { outputDir: dir })
  assert.equal(launches.mock.callCount(), 1)
  assert.equal(result.status, 'failed')
  assert.deepEqual(result.items.map(item => item.outcome), ['failed', 'duplicate', 'failed'])
  assert.deepEqual(result.skipped, [url])
  assert.equal(result.errors.length, 2)
})

test('image restrictions propagate and existing image directory links are rejected', async t => {
  const dir = await workspace(t)
  const fetcher = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }))
  const urls = ['https://192.0.2.1/a.jpg', 'https://192.0.2.1/b.jpg']
  const result = await downloadImages(urls, dir, url, config)
  assert.equal(fetcher.mock.callCount(), 1)
  assert.ok(result.warnings.includes('image_http_429'))
  assert.ok(result.warnings.includes('image_access_restricted'))
  await symlink(await workspace(t), join(dir, 'linked'), 'junction')
  await assert.rejects(downloadImages(urls, dir, url, { ...config, images_dir: 'linked/sub' }), /symlinks/)
})

test('malformed cookies are never echoed', { skip: !findChromePath() }, async t => {
  const dir = await workspace(t)
  const cookies = join(dir, 'bad.json')
  await writeFile(cookies, 'sid=FAKE99; lang=en')
  const result = await crawlUrls([url], { ...config, cookies_file: cookies }, { outputDir: dir })
  assert.equal(result.status, 'failed')
  assert.match(result.errors[0], /cookies_file/)
  assert.doesNotMatch(JSON.stringify(result), /FAKE99/)
})

test('local eval fixtures report exact quality and preserve completed writes on cleanup errors', { skip: !findChromePath() }, async t => {
  const dir = await workspace(t)
  const server = createServer(fixture)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const base = `http://127.0.0.1:${addr.port}`
  const newPage = BrowserManager.prototype.newPage
  t.mock.method(BrowserManager.prototype, 'newPage', async function (this: BrowserManager) {
    const page = await newPage.call(this)
    const close = page.close.bind(page)
    t.mock.method(page, 'close', async () => { await close(); throw Error('cleanup') })
    return page
  })
  const result = await crawlUrls(['missing', 'post', 'no-date', 'instructions', 'limited'].map(s => `${base}/${s}`), config, { outputDir: dir })
  assert.equal(result.status, 'partial')
  assert.equal(result.files.length, 3)
  assert.equal(result.articleCount, 3)
  assert.deepEqual(result.items.filter(item => item.outcome === 'saved').map(item => item.warnings), [[], ['missing_date'], []])
  assert.match(await readFile(result.files[2], 'utf8'), /  echo fixture/)
  assert.match(result.errors[0], /404/)
  assert.match(result.errors[1], /429/)
})

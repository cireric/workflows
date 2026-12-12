import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeArticle } from '../src/output/writer.ts'
import { fileName, slugify, normalizeDate } from '../src/output/filename.ts'
import { testConfig } from './helpers.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'

test('slugify and file names are deterministic', () => {
  assert.equal(slugify('Hello: World?'), 'Hello-World')
  assert.equal(slugify('中文标题（一）'), '中文标题-一')
  assert.equal(normalizeDate('2026年9月5日 19:11'), '2026-09-05')
  assert.match(fileName('Title', 'https://example.com/a'), /^\d{4}-\d{2}-\d{2}-Title-[0-9a-f]{12}\.md$/)
})

test('writeArticle writes frontmatter and deduplicates by source URL', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-test-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'A Test Article',
      author: '作者：Tester',
      date: '2026-09-05',
      url: 'https://example.com/post',
      contentHtml: '<h1>A Test Article</h1><p>Hello <strong>world</strong></p>',
      images: [],
    }
    const first = await writeArticle(article, context, dir)
    assert.ok(first)
    const text = await readFile(first.path, 'utf8')
    assert.match(text, /^---\ntitle: "A Test Article"/)
    assert.match(text, /source_url: "https:\/\/example\.com\/post"/)
    assert.match(text, /author: "Tester"/)
    assert.match(text, /published: "2026-09-05"/)
    assert.match(text, /fidelity: "full"/)
    assert.match(text, /status: "complete"/)
    assert.match(text, /# A Test Article/)
    const second = await writeArticle(article, context, dir)
    assert.equal(second, undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('writeArticle records partial fidelity and missing metadata warnings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-partial-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'Partial Article',
      author: '',
      date: '',
      url: 'https://example.com/partial',
      contentHtml: '<article><h1>Partial Article</h1><p>Body.</p></article>',
      images: [],
      warnings: ['x_media_not_captured'],
    }
    const result = await writeArticle(article, context, dir)
    assert.ok(result)
    assert.ok(result.warnings.includes('x_media_not_captured'))
    assert.ok(result.warnings.includes('missing_author'))
    assert.ok(result.warnings.includes('missing_date'))
    const text = await readFile(result.path, 'utf8')
    assert.match(text, /fidelity: "partial"/)
    assert.match(text, /status: "partial"/)
    assert.match(text, /warnings: \["x_media_not_captured", "missing_author", "missing_date"\]/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('final file preserves code verbatim, including bylines, nested fences and tail markers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-code-'))
  try {
    const code = 'Author: Tester\n-   key: value  \n    next: 2\n#\n\n\n  ```\n广告\n~~~\n href="x" data-id="y"'
    const article = {
      title: 'Code', author: 'Tester', date: '2026-01-01', url: 'https://example.org/code', images: [],
      contentHtml: `<pre><code class="language-yaml">${code}</code></pre><p>甲<br>乙</p><pre>  raw  <br>new line</pre>`,
    }
    const result = await writeArticle(article, {
      config: testConfig(), platformConfig: PLATFORMS.generic, platformId: 'generic',
    }, dir)
    assert.ok(result)
    const text = await readFile(result.path, 'utf8')
    assert.ok(text.includes('````yaml\n' + code + '\n````'))
    assert.ok(text.includes('甲  \n乙'))
    assert.ok(text.includes('```\n  raw  \nnew line\n```'))
    assert.equal(result.fidelity, 'full')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('tail truncation is recorded in warnings and keeps the body before it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-tail-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'Tail Article',
      author: 'Author',
      date: '2026-01-01',
      url: 'https://example.com/tail',
      contentHtml: '<article><h1>Tail Article</h1><p>Body paragraph.</p><p>广告</p><p>Tail noise.</p></article>',
      images: [],
    }
    const result = await writeArticle(article, context, dir)
    assert.ok(result)
    assert.ok(result.warnings.includes('tail_noise_trimmed'))
    const text = await readFile(result.path, 'utf8')
    assert.match(text, /Body paragraph/)
    assert.doesNotMatch(text, /Tail noise/)
    assert.match(text, /fidelity: "partial"/)
    assert.match(text, /status: "partial"/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})


test('remote image URLs remain a warning without downgrading fidelity', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-remote-image-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'Remote Image Article',
      author: 'Author',
      date: '2026-01-01',
      url: 'https://example.com/remote-image',
      contentHtml: '<article><h1>Remote Image Article</h1><p>Body.</p><img src="https://example.com/a.jpg" alt="A"></article>',
      images: [],
    }
    const result = await writeArticle(article, context, dir)
    assert.ok(result)
    assert.ok(result.warnings.includes('images_remote'))
    const text = await readFile(result.path, 'utf8')
    assert.match(text, /fidelity: "full"/)
    assert.match(text, /status: "complete"/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('empty-body errors do not expose sensitive URL parameters', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-empty-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'Empty',
      author: '',
      date: '',
      url: 'https://example.com/post?token=SECRET123&ok=1',
      contentHtml: '<article></article>',
      images: [],
    }
    await assert.rejects(
      writeArticle(article, context, dir),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        assert.doesNotMatch(message, /SECRET123/)
        return true
      },
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('missing date alone is enough to mark the archive partial', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-missing-date-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'No Date',
      author: 'Author',
      date: '',
      url: 'https://example.com/no-date',
      contentHtml: '<article><h1>No Date</h1><p>Body.</p></article>',
      images: [],
    }
    const result = await writeArticle(article, context, dir)
    assert.ok(result)
    assert.ok(result.warnings.includes('missing_date'))
    const text = await readFile(result.path, 'utf8')
    assert.match(text, /fidelity: "partial"/)
    assert.match(text, /status: "partial"/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('preserves www in source_url but dedupes bare domain canonically', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-source-url-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'Source URL',
      author: 'Author',
      date: '2026-01-01',
      url: 'https://www.example.com/post?utm_source=feed',
      contentHtml: '<article><h1>Source URL</h1><p>Body.</p></article>',
      images: [],
    }
    const first = await writeArticle(article, context, dir)
    assert.ok(first)
    const text = await readFile(first.path, 'utf8')
    assert.match(text, /source_url: "https:\/\/www\.example\.com\/post"/)
    const duplicate = await writeArticle({ ...article, url: 'https://example.com/post' }, context, dir)
    assert.equal(duplicate, undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('body credentials are not stored, including auto-links and signed images', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-signed-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const url = 'https://example.org/post'
    const image = url + '/photo?signature=TEST_ONLY'
    const article = {
      title: 'Links', author: 'A', date: '2026-10-01', url, images: [image],
      contentHtml: `<a href="/s?mid=11&amp;token=TEST_ONLY&amp;idx=2#intro">read</a>
        <a href="/post?token=TEST_ONLY">${url}?token=TEST_ONLY</a><img src="${image}">
        <p>See ${url}?access_token=TEST_ONLY。继续</p><img src="/ok.png" alt="${image}">`,
    }
    const saved = await writeArticle({ ...article, title: `Links ${image}` }, context, dir)
    assert.ok(saved)
    const text = await readFile(saved.path, 'utf8')
    assert.doesNotMatch(saved.path, /TEST_ONLY/)
    assert.doesNotMatch(text, /TEST/)
    assert.ok(text.includes('See https://example.org/post。继续'))
    assert.ok(text.includes('https://example.org/s?mid=11&idx=2#intro'))
    assert.equal(saved.fidelity, 'partial')
    assert.ok(saved.warnings.includes('sensitive_url_redacted'))
    const local = await writeArticle({ ...article, url: url + '2', contentHtml: `<img src="${image}">` },
      context, dir, { [image]: 'images/photo.png' })
    assert.ok(local)
    assert.equal(local.fidelity, 'full')
    assert.match(await readFile(local.path, 'utf8'), /!\[\]\(images\/photo.png\)/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('source_url strips key and auth-code variants', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-source-secrets-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'Secrets',
      author: 'Author',
      date: '2026-01-01',
      url: 'https://example.com/post?privateKey=SECRET&accessKey=SECRET2&auth_code=SECRET3&ok=1',
      contentHtml: '<article><h1>Secrets</h1><p>Body.</p></article>',
      images: [],
    }
    const result = await writeArticle(article, context, dir)
    assert.ok(result)
    const text = await readFile(result.path, 'utf8')
    assert.doesNotMatch(text, /SECRET/)
    assert.match(text, /source_url: "https:\/\/example\.com\/post\?ok=1"/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('adapter full fidelity cannot override missing metadata', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-fidelity-override-'))
  try {
    const config = testConfig()
    const context = { config, platformConfig: PLATFORMS.generic, platformId: 'generic' as const }
    const article = {
      title: 'Override',
      author: '',
      date: '',
      url: 'https://example.com/override',
      contentHtml: '<article><h1>Override</h1><p>Body.</p></article>',
      images: [],
      fidelity: 'full' as const,
    }
    const result = await writeArticle(article, context, dir)
    assert.ok(result)
    const text = await readFile(result.path, 'utf8')
    assert.match(text, /fidelity: "partial"/)
    assert.match(text, /status: "partial"/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crawlUrls } from '../src/app.ts'
import { testConfig } from './helpers.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'
import { BrowserManager, findChromePath } from '../src/browser/manager.ts'

let server: Server
let base = ''
let restrictedHits = 0
const directHits: number[] = []
const skip = !findChromePath()

before(async () => {
  server = createServer((request, response) => {
    const path = request.url ?? '/'
    if (path === '/limited' || path === '/after-limit') {
      restrictedHits++
      response.writeHead(429).end()
      return
    }
    if (path.startsWith('/ok/')) directHits.push(Date.now())
    if (path === '/question/1/answer/123') {
      response.writeHead(302, { location: '/question/1' }).end()
      return
    }
    if (path === '/question/1') {
      response.end('<h1 class="QuestionHeader-title">Question</h1><div class="RichText">Wrong answer</div>')
      return
    }
    if (path === '/preview' || path === '/login-wall') {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      const text = path === '/preview' ? `${'Preview '.repeat(90)}<p>订阅后继续阅读</p>` : '<p>请登录后查看全文</p>'
      response.end(`<article><h1>Premium</h1><div class="author">A</div><div class="date">2026-01-01</div>${text}</article>`)
      return
    }
    if (path === '/wall') {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end('<main><h1>文章</h1><p>登录后继续阅读</p></main>')
      return
    }
    if (path === '/404') {
      response.statusCode = 404
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end('<article><h1>Page not found</h1><p>This is a 404.</p></article>')
      return
    }
    if (path === '/login') {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end('<main><h1>Sign in</h1><p>Please log in to continue.</p></main>')
      return
    }
    if (path === '/feed') {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end(`<main style="height:2000vh"><a href="/post/ok">old</a></main><script>
        let step = 0
        const scroll = window.scrollBy.bind(window)
        window.scrollBy = opts => {
          scroll(opts)
          if (++step > 2) throw Error('unnecessary scroll')
          document.querySelector('a').href = '/post/' + step
        }
      </script>`)
      return
    }
    if (path === '/list') {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end('<main><a href="/post/bad">Bad</a><a href="/post/ok">OK</a></main>')
      return
    }
    if (path === '/post/bad') {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end('<article></article>')
      return
    }
    if (path === '/post/ok') {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end('<article><h1>OK Article</h1><p>Good body.</p></article>')
      return
    }
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end('<article><h1>OK</h1><p>Good body.</p></article>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('test server did not bind')
  base = `http://127.0.0.1:${address.port}`
})

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

test('access walls do not land and HTTP 429 stops further same-origin navigation', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-limits-'))
  try {
    const result = await crawlUrls(['wall', 'limited', 'after-limit'].map(path => `${base}/${path}`),
      testConfig({ delay: 0, delay_jitter: 0 }), { outputDir: dir })
    assert.equal(result.status, 'failed')
    assert.match(result.errors.join('\n'), /access blocked.*\n.*HTTP 429.*\n.*blocked earlier/)
    assert.equal(restrictedHits, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('redirected answers and short or long walls never become archives', { skip }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-target-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const custom = { ...PLATFORMS, zhihu: { ...PLATFORMS.zhihu, article_patterns: [`${new URL(base).host}/question/`], wait_until: 'domcontentloaded' as const } }
  const result = await crawlUrls(['/question/1/answer/123', '/preview', '/login-wall'].map(path => base + path),
    testConfig({ delay: 0, delay_jitter: 0 }), { outputDir: dir }, custom)
  assert.deepEqual(result.files, [])
  assert.equal(result.status, 'failed')
  assert.match(result.errors[0], /target changed/)
  assert.match(result.errors[1], /access blocked/)
  assert.match(result.errors[2], /access blocked/)
  assert.deepEqual(result.items.map(item => item.inputIndex), [0, 1, 2])
})

test('partial failures are reported and successful articles still land', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-navigation-'))
  try {
    const config = { ...(testConfig()), delay_jitter: 0 }
    const result = await crawlUrls([`${base}/404`, `${base}/login`, `${base}/ok`], config, {
      outputDir: dir,
      delay: 0,
    })
    assert.equal(result.status, 'partial')
    assert.equal(result.files.length, 1)
    assert.equal(result.articleCount, 1)
    assert.equal(result.errors.length, 2)
    assert.match(result.errors.join('\n'), /HTTP 404/)
    assert.match(result.errors.join('\n'), /access blocked/)
    const article = await readFile(result.files[0]!, 'utf8')
    assert.match(article, /# OK/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a failed article in a list does not abort later links', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-list-isolation-'))
  try {
    const config = { ...(testConfig()), delay_jitter: 0 }
    const escapePattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const host = new URL(base).host
    const custom = {
      ...PLATFORMS,
      sspai: {
        ...PLATFORMS.sspai,
        list_patterns: [`^${escapePattern(host)}/list$`],
        article_patterns: [`^${escapePattern(host)}/post/`],
        list_link_selector: "a[href*='/post/']",
        article_selector: 'article',
        title_selector: 'h1',
        wait_selector: 'article',
        needs_scroll: false,
        wait_until: 'domcontentloaded' as const,
      },
    }
    const result = await crawlUrls([`${base}/list`], config, { outputDir: dir, delay: 0 }, custom)
    assert.equal(result.status, 'partial')
    assert.equal(result.files.length, 1)
    assert.equal(result.errors.length, 1)
    assert.match(result.errors[0] ?? '', /\/post\/bad:/)
    assert.match(await readFile(result.files[0]!, 'utf8'), /# OK Article/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('virtual list keeps earlier links and stops when two new candidates are available', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-feed-'))
  try {
    const host = new URL(base).host.replaceAll('.', '\\.')
    const custom = { ...PLATFORMS, sspai: {
      ...PLATFORMS.generic, needs_scroll: true, article_patterns: [`${host}/post/`], list_patterns: [`${host}/feed$`],
    } }
    const config = testConfig({ delay: 0, delay_jitter: 0, scroll_step_delay: 0, scroll_settle_delay: 0 })
    const result = await crawlUrls([`${base}/post/ok`, `${base}/feed`], config, { outputDir: dir, limit: 2 }, custom)
    assert.deepEqual(result.errors, [])
    assert.deepEqual(result.skipped, [`${base}/post/ok`])
    assert.deepEqual(result.items.map(item => item.url), ['ok', 'ok', '1', '2'].map(id => `${base}/post/${id}`))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('scroll reaches fixed-height lazy content and caps unbounded growth', { skip }, async () => {
  const browser = new BrowserManager(testConfig({ scroll_step_delay: 0.02, scroll_settle_delay: 0.03 }))
  try {
    await browser.start()
    const page = await browser.newPage()
    await page.setContent(`<main style="height:1600vh"></main><script>
      addEventListener('scroll', () => {
        if (scrollY >= innerHeight * 14) document.title = 'loaded'
      })
    </script>`)
    assert.equal(await browser.scroll(page), 'bottom')
    assert.equal(await page.title(), 'loaded')
    assert.equal(await page.evaluate(() => scrollY), 0)
    await page.setContent(`<main style="height:200vh"></main><script>
      window.scrollBy = () => document.querySelector('main').style.height = (document.body.scrollHeight + 100) + 'px'
    </script>`)
    assert.equal(await browser.scroll(page, async () => false), 'step_cap')
  } finally {
    await browser.close()
  }
})

test('direct multi-url runs apply the configured delay', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-direct-delay-'))
  try {
    const config = { ...(testConfig()), delay: 1, delay_jitter: 0 }
    directHits.length = 0
    const result = await crawlUrls([`${base}/ok/1`, `${base}/ok/2`, `${base}/ok/3`], config, {
      outputDir: dir,
      delay: 1,
    })
    assert.equal(directHits.length, 3)
    assert.equal(result.status, 'ok')
    assert.equal(result.files.length, 3)
    for (const [index, time] of directHits.entries()) {
      if (index) assert.ok(time - directHits[index - 1] >= 900, 'missing delay between navigations')
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

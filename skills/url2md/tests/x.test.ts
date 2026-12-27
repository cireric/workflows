import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { offlineBrowser, testConfig } from './helpers.ts'
import { findChromePath } from '../src/browser/manager.ts'
import { buildXArticle, extractXDom, fetchXMeta, statusIdFromUrl, xAdapter, type XMeta } from '../src/platforms/x.ts'
import { articleIdFromUrl, buildXStandaloneArticle } from '../src/platforms/x-article.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'
import { ExtractError } from '../src/errors.ts'
import { assertTarget } from '../src/app.ts'

const skip = !findChromePath()
const STATUS_ID = '2129810628533440681'
const ARTICLE_ID = '2135264449074450534'
const ARTICLE_URL = `https://x.com/yusen/article/${ARTICLE_ID}`
const ARTICLE_TITLE = '提示词终极指南：土豆姐 lauren 是怎么跟 AI 对话的？（附 12 套大白话提示词写法）'
const META: XMeta = {
  id: STATUS_ID,
  name: '梭哈.AI',
  handle: '@SUOHA_AI',
  createdAt: '2026-12-07T05:29:58.000Z',
  text: '看完了土豆姐 @poteto 的全部推文，太牛逼了',
  articleId: '2129796770049773568',
  articleTitle: ARTICLE_TITLE,
}

test('resolves the status id from x.com and twitter.com links', () => {
  assert.equal(statusIdFromUrl('https://x.com/SUOHA_AI/status/2129810628533440681'), STATUS_ID)
  assert.equal(statusIdFromUrl('https://twitter.com/anyone/status/2129810628533440681?s=20'), STATUS_ID)
  assert.equal(statusIdFromUrl('https://x.com/SUOHA_AI'), '')
})

test('resolves standalone article ids without confusing them with status ids', () => {
  assert.equal(articleIdFromUrl(ARTICLE_URL), ARTICLE_ID)
  assert.equal(articleIdFromUrl(`https://x.com/i/article/${ARTICLE_ID}`), ARTICLE_ID)
  assert.equal(articleIdFromUrl(`https://twitter.com/writer/article/${ARTICLE_ID}?s=20`), ARTICLE_ID)
  assert.equal(articleIdFromUrl(`https://x.com/yusen/status/${STATUS_ID}`), '')
  assert.equal(articleIdFromUrl('https://x.com/yusen'), '')
})

test('accepts X article URL form changes only for the same article', () => {
  const context = { config: testConfig(), platformConfig: PLATFORMS.x, platformId: 'x' as const }
  assert.doesNotThrow(() => assertTarget(`https://x.com/i/article/${ARTICLE_ID}`, ARTICLE_URL, context))
  assert.doesNotThrow(() => assertTarget(ARTICLE_URL, `https://twitter.com/i/article/${ARTICLE_ID}`, context))
  assert.throws(
    () => assertTarget(ARTICLE_URL, 'https://x.com/yusen/article/2135264449074450535', context),
    /navigation target changed/,
  )
  assert.throws(
    () => assertTarget(ARTICLE_URL, 'https://x.com/i/flow/login', context),
    /navigation target changed/,
  )
})

const ARTICLE_HTML = `
  <div class="bg-primary min-h-dvh">
    <div class="mx-auto max-w-[696px]">
      <h1 class="font-article" data-article-part="title">The Unscalable：那些无法被 AI 加速的东西</h1>
      <div data-article-part="byline">
        <a href="/yusen"><span data-article-share="name">Yusen DAI | 戴雨森</span></a>
        <span><bdi>@yusen</bdi><time datetime="2026-12-22T06:41:30.000Z">12月22日</time><span>6 分钟阅读</span></span>
      </div>
      <div data-engagement-action="reply"><button>93</button></div>
      <div class="mt-7" data-article-part="body">
        <style>.noise { color: red }</style>
        <div class="x-article-body">
          <div class="contents" data-article-body-html="">
            <p>第一段正文</p>
            <h2>章节</h2>
            <p>含 <strong>重点</strong> 与图片</p>
            <p><img src="https://offline.test/media/cover.jpg" alt=""></p>
          </div>
        </div>
      </div>
    </div>
  </div>
`

test('extracts a standalone X article with its byline and rich body', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.route(ARTICLE_URL, route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: ARTICLE_HTML,
    }))
    await page.goto(ARTICLE_URL, { waitUntil: 'domcontentloaded' })
    const article = await xAdapter.extractArticle(page, {
      config: testConfig(),
      platformConfig: PLATFORMS.x,
      platformId: 'x',
      requestedUrl: ARTICLE_URL,
    })
    assert.equal(article.title, 'The Unscalable：那些无法被 AI 加速的东西')
    assert.equal(article.author, '@yusen')
    assert.equal(article.date, '2026-12-22T06:41:30.000Z')
    assert.equal(article.url, ARTICLE_URL)
    assert.match(article.contentHtml, /<h2>章节<\/h2>/)
    assert.match(article.contentHtml, /<strong>重点<\/strong>/)
    assert.doesNotMatch(article.contentHtml, /noise|6 分钟阅读|93/)
    assert.deepEqual(article.images, ['https://offline.test/media/cover.jpg'])
    assert.deepEqual(article.warnings, [])
    assert.equal(article.fidelity, 'full')
  } finally {
    await browser.close()
  }
})

test('reports a missing standalone article body instead of returning an empty article', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent('<h1 data-article-part="title">只有标题</h1>')
    await assert.rejects(
      () => buildXStandaloneArticle(page, { articleId: ARTICLE_ID, pageUrl: ARTICLE_URL }),
      (error: unknown) => error instanceof ExtractError && /x_article_body_not_found/.test(error.message),
    )
  } finally {
    await browser.close()
  }
})

test('canonicalizes /i/article URLs to the author path for dedupe', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    const shortUrl = `https://x.com/i/article/${ARTICLE_ID}`
    await page.route(shortUrl, route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: ARTICLE_HTML,
    }))
    await page.goto(shortUrl, { waitUntil: 'domcontentloaded' })
    const article = await xAdapter.extractArticle(page, {
      config: testConfig(),
      platformConfig: PLATFORMS.x,
      platformId: 'x',
      requestedUrl: shortUrl,
    })
    assert.equal(article.url, ARTICLE_URL)
    assert.equal(article.author, '@yusen')
  } finally {
    await browser.close()
  }
})

test('falls back to byline profile link and date text, and flags media', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(`
      <h1 data-article-part="title">Fallback</h1>
      <div data-article-part="byline">
        <a href="/yusen">Yusen</a>
        <time>2026年12月22日</time>
      </div>
      <div data-article-part="body">
        <div data-article-body-html="">
          <p>Body</p>
          <video src="https://offline.test/media/clip.mp4"></video>
        </div>
      </div>
    `)
    const article = await buildXStandaloneArticle(page, { articleId: ARTICLE_ID, pageUrl: ARTICLE_URL })
    assert.equal(article.author, '@yusen')
    assert.equal(article.date, '2026年12月22日')
    assert.equal(article.url, ARTICLE_URL)
    assert.deepEqual(article.warnings, ['x_media_missing'])
    assert.equal(article.fidelity, 'partial')
  } finally {
    await browser.close()
  }
})

test('X metadata stops on access restrictions for the rest of the batch', async () => {
  for (const status of [403, 429]) {
    const blocked = new Set<string>()
    let calls = 0
    const fake = async () => { calls++; return new Response('', { status }) }
    await fetchXMeta('1', fake, blocked)
    await fetchXMeta('2', fake, blocked)
    assert.equal(calls, 1)
  }
})

test('maps the public tweet metadata channel', async () => {
  const fake: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        __typename: 'Tweet',
        created_at: '2026-12-07T05:29:58.000Z',
        text: 'tweet body',
        user: { name: '梭哈.AI', screen_name: 'SUOHA_AI' },
        article: { rest_id: '2129796770049773568', title: ARTICLE_TITLE },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  const meta = await fetchXMeta(STATUS_ID, fake)
  assert.deepEqual(meta, {
    id: STATUS_ID,
    name: '梭哈.AI',
    handle: '@SUOHA_AI',
    createdAt: '2026-12-07T05:29:58.000Z',
    text: 'tweet body',
    articleId: '2129796770049773568',
    articleTitle: ARTICLE_TITLE,
  })
  const missing = await fetchXMeta(STATUS_ID, async () => new Response('', { status: 404 }))
  assert.equal(missing, undefined)
})

test('extracts the focal post with its inline article and quoted posts', { skip }, async () => {
  const html = await readFile(new URL('./fixtures/x-status-2129810628533440681.html', import.meta.url), 'utf8')
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(html)
    const dom = await extractXDom(page, STATUS_ID)
    assert.ok(dom)
    assert.equal(dom.title, ARTICLE_TITLE)

    const article = await buildXArticle(page, { statusId: STATUS_ID, meta: META })
    assert.equal(article.title, ARTICLE_TITLE)
    assert.equal(article.author, '@SUOHA_AI')
    assert.equal(article.url, `https://x.com/SUOHA_AI/status/${STATUS_ID}`)
    assert.equal((article.contentHtml.match(/<h2>/g) ?? []).length, 3)
    assert.equal((article.contentHtml.match(/<pre>/g) ?? []).length, 12)
    assert.equal((article.contentHtml.match(/<blockquote><p><strong>/g) ?? []).length, 23)
    assert.equal((article.contentHtml.match(/<img /g) ?? []).length, 6)
    assert.equal(dom.blocks.flatMap(block => block.kind === 'tweet' ? block.images : []).length, 5)
    assert.match(article.contentHtml, /<img src="https:\/\/pbs\.twimg\.com\/media\/HY6bCZGWsAAkM7U/)
    assert.equal(article.images.length, 6)
    assert.match(article.contentHtml, /提示词要敢提/)
    assert.doesNotMatch(article.contentHtml, /my AIE talk is up/)
    assert.ok(article.warnings?.includes('x_text_truncated'))
    assert.ok(article.warnings?.includes('x_media_missing'))
    assert.equal(article.fidelity, 'partial')
  } finally {
    await browser.close()
  }
})

test('falls back to DOM metadata when the JSON channel is unavailable', { skip }, async () => {
  const html = await readFile(new URL('./fixtures/x-status-2129810628533440681.html', import.meta.url), 'utf8')
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(html)
    const article = await buildXArticle(page, { statusId: STATUS_ID })
    assert.equal(article.author, '@SUOHA_AI')
    assert.equal(article.date, '2026年12月7日')
    assert.ok(article.warnings?.includes('x_meta_unavailable'))
    assert.equal(article.fidelity, 'partial')
  } finally {
    await browser.close()
  }
})

test('rejects article previews and flags incomplete tweets with mixed media', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    const link = `<a href="/alice/status/${STATUS_ID}"><time>now</time></a>`
    await page.setContent(`<article><div>Intro</div><div><h1>Title</h1><style></style></div>${link}</article>`)
    await assert.rejects(buildXArticle(page, { statusId: STATUS_ID, meta: META }), /structure_mismatch/)
    await page.setContent(`<article><div>Other <a href="/alice/status/${STATUS_ID}">see this</a></div></article>
      <article><div>Original<img src="https://offline.test/media/photo.jpg"></div><div>Show more</div>${link}</article>`)
    const result = await buildXArticle(page, { statusId: STATUS_ID, meta: { ...META, articleTitle: '', articleId: '' } })
    assert.match(result.contentHtml, /Original/)
    assert.doesNotMatch(result.contentHtml, /Other/)
    assert.equal(result.fidelity, 'partial')
    assert.ok(result.warnings?.includes('x_text_truncated'))
    assert.deepEqual(result.images, ['https://offline.test/media/photo.jpg'])
  } finally {
    await browser.close()
  }
})

test('extracts posts rendered with div-only text containers', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(`
      <article>
        <div class="@container/post flex flex-col gap-2">
          <div class="flex flex-col gap-3">
            <div class="flex gap-2">
              <div data-post-avatar="true"><img src="https://offline.test/profile_images/a.jpg"></div>
              <div class="flex min-w-0 flex-1 flex-col">
                <div class="flex flex-col items-start"><div>Alice</div><div>@alice</div></div>
              </div>
            </div>
            <div class="flex items-center gap-1"><button><span>显示翻译</span></button></div>
            <div class="text-lead whitespace-pre-wrap" dir="auto" lang="en"><span>First line.</span><span> Second line.</span></div>
            <div class="text-secondary"><span>8:37 · 2026年12月7日</span><span>·</span><span>1.2万</span><span>浏览</span></div>
          </div>
          <div class="mt-3"><div class="flex">
            <div data-engagement-action="reply"><button>1715</button></div>
            <div data-engagement-action="like"><button>5.7万</button></div>
          </div></div>
        </div>
        <a href="/alice/status/${STATUS_ID}"><time datetime="2026-12-07T05:29:58.000Z">now</time></a>
      </article>`)
    const dom = await extractXDom(page, STATUS_ID)
    assert.ok(dom)
    assert.equal(dom.blocks.length, 1)
    assert.equal(dom.blocks[0]?.kind, 'paragraph')
    if (dom.blocks[0]?.kind !== 'paragraph') return
    assert.match(dom.blocks[0].html, /First line\./s)
    assert.match(dom.blocks[0].html, /Second line\./s)
    assert.doesNotMatch(dom.blocks[0].html, /显示翻译|1715|5\.7万/)
  } finally {
    await browser.close()
  }
})

test('fails when the page has no focal post anchor', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(
      '<article><div>@alice</div><div>2h</div><div>Someone else</div></article><article><div>@bob</div><div>1h</div><div>Other</div></article>',
    )
    await assert.rejects(
      () => buildXArticle(page, { statusId: STATUS_ID, meta: META }),
      (error: unknown) => error instanceof ExtractError && /x_focal_tweet_not_found/.test(error.message),
    )
    await page.setContent(`<article><div>Other</div><a href="/alice/status/${STATUS_ID}">reference</a>
      <a href="/bob/status/456"><time>today</time></a></article>`)
    assert.equal(await extractXDom(page, STATUS_ID), undefined)
    await page.setContent(['alice', 'bob'].map(name => `<article><div>${name}</div>
      <a href="/${name}/status/${STATUS_ID}"><time>today</time></a></article>`).join(''))
    assert.equal(await extractXDom(page, STATUS_ID), undefined)
  } finally {
    await browser.close()
  }
})

test('keeps only the focal post and its quoted posts, not the timeline', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(`
      <article><a href="/bob/status/${STATUS_ID}0">prefix</a></article>
      <article><article><a href="/alice/status/${STATUS_ID}">quote</a></article></article>
      <article>
        <div><span>Alice</span><span>@alice</span></div>
        <div>Focal tweet body</div>
        <div><img src="https://example.org/media/inside.jpg"></div>
        <div>
          <h1>An inline article</h1>
          <style>.x{}</style>
          <div><p>Article paragraph</p><h2>Section</h2><pre>prompt text</pre></div>
          <div role="link"><div><article>
            <div><span>Bob</span><span>@bob</span></div>
            <div>2h</div>
            <div>Quoted body</div>
            <div>12</div><div>Reply</div>
          </article></div></div>
        </div>
        <a href="/alice/status/${STATUS_ID}"><time>time</time></a>
      </article>
      <article><div>@carol</div><div>1h</div><div>timeline tweet</div></article>
    `)
    const article = await buildXArticle(page, { statusId: STATUS_ID, meta: META })
    assert.match(article.contentHtml, /Focal tweet body/)
    assert.deepEqual(article.images, ['https://example.org/media/inside.jpg'])
    assert.match(article.contentHtml, /Article paragraph/)
    assert.match(article.contentHtml, /<h2>Section<\/h2>/)
    assert.match(article.contentHtml, /<pre><code>prompt text<\/code><\/pre>/)
    assert.match(article.contentHtml, /Quoted body/)
    assert.doesNotMatch(article.contentHtml, /timeline tweet/)
  } finally {
    await browser.close()
  }
})

import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { findChromePath } from '../src/browser/manager.ts'
import { offlineBrowser, testConfig } from './helpers.ts'
import { adapterFor } from '../src/platforms/index.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'
import { articleImages } from '../src/extract/dom.ts'
import { configAdapter } from '../src/platforms/generic.ts'
import { zhihuAdapter } from '../src/platforms/zhihu.ts'
import type { PlatformId } from '../src/config/schema.ts'

const skip = !findChromePath()
let browser: Awaited<ReturnType<typeof offlineBrowser>>

before(async () => {
  if (!skip) browser = await offlineBrowser()
})

after(async () => {
  await browser?.close()
})

interface Case {
  platform: PlatformId
  html: string
  title: string
  author: string
  date: string
  body: string
  image?: string
}

const cases: Case[] = [
  {
    platform: 'wechat',
    html: '<h1 id="activity-name">WeChat Title</h1><span id="js_name">WeChat Author</span><em id="publish_time">2026年9月5日</em><div id="js_content"><p>WeChat body</p><img data-src="https://example.com/wechat.jpg" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="></div>',
    title: 'WeChat Title',
    author: 'WeChat Author',
    date: '2026年9月5日',
    body: 'WeChat body',
    image: 'https://example.com/wechat.jpg',
  },
  {
    platform: 'jianshu',
    html: '<article><h1>Jianshu Title</h1><div class="author"><span class="name">Jianshu Author</span></div><div class="publish-time">2026-01-02</div><p>Jianshu body</p></article>',
    title: 'Jianshu Title',
    author: 'Jianshu Author',
    date: '2026-01-02',
    body: 'Jianshu body',
  },
  {
    platform: 'bilibili',
    html: '<div class="article-content"><h1 class="title">Bilibili Title</h1><span class="author-name">Bilibili Author</span><span class="publish-time">2026-01-03</span><p>Bilibili body</p></div>',
    title: 'Bilibili Title',
    author: 'Bilibili Author',
    date: '2026-01-03',
    body: 'Bilibili body',
  },
  {
    platform: 'sspai',
    html: '<div class="wangEditor-txt"><h1 class="article__header__title">SSPAI Title</h1><span class="ss__user__card__nickname__wrapper">SSPAI Author</span><span class="article__header__date">2026-01-04</span><p>SSPAI body</p></div>',
    title: 'SSPAI Title',
    author: 'SSPAI Author',
    date: '2026-01-04',
    body: 'SSPAI body',
  },
  {
    platform: 'zhihu',
    html: '<h1 class="Post-Title">Zhihu Title</h1><span class="AuthorInfo-name">Zhihu Author</span><div class="ContentItem-time">2026-01-05</div><div class="Post-RichText"><p>Zhihu body</p></div>',
    title: 'Zhihu Title',
    author: 'Zhihu Author',
    date: '2026-01-05',
    body: 'Zhihu body',
  },
  {
    platform: 'generic',
    html: '<article><h1>Generic Title</h1><p>Generic body</p></article>',
    title: 'Generic Title',
    author: '',
    date: '',
    body: 'Generic body',
  },
]

test('config-driven platform selectors and Zhihu article extraction', { skip }, async () => {
  const config = testConfig()
  const page = await browser.newPage()
  try {
    for (const item of cases) {
      await page.setContent(item.html)
      const adapter = adapterFor(item.platform)
      const article = await adapter.extractArticle(page, {
        config,
        platformConfig: PLATFORMS[item.platform],
        platformId: item.platform,
      })
      assert.equal(article.title, item.title, item.platform)
      assert.equal(article.author, item.author, item.platform)
      assert.equal(article.date, item.date, item.platform)
      assert.match(article.contentHtml, new RegExp(item.body), item.platform)
      if (item.image) assert.ok(article.images.includes(item.image), item.platform)
    }
  } finally {
    await page.close()
  }
})

test('generic prefers article to its enclosing main and only collects its images', { skip }, async () => {
  const page = await browser.newPage()
  try {
    await page.route('**/*', route => route.abort())
    await page.setContent(`<main><h1>Menu</h1><article><h1>Target</h1><p>Content</p>
      <img src="https://example.org/keep.jpg"></article><aside>Noise<img src="https://example.org/ad.jpg"></aside></main>`)
    const result = await configAdapter.extractArticle(page, {
      config: testConfig(), platformId: 'generic', platformConfig: PLATFORMS.generic,
    })
    assert.equal(result.title, 'Target')
    assert.doesNotMatch(result.contentHtml, /Noise/)
    assert.deepEqual(result.images, ['https://example.org/keep.jpg'])
  } finally {
    await page.close()
  }
})

test('Zhihu binds body, author, date and images to the exact requested answer', { skip }, async () => {
  const page = await browser.newPage()
  const context = { config: testConfig(), platformId: 'zhihu' as const, platformConfig: PLATFORMS.zhihu }
  try {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `
      <h1 class="QuestionHeader-title">Question</h1><div class="RichText">Description</div>
      <div class="AnswerItem" data-answer-id="1234"><span class="AuthorInfo-name">Wrong</span>
        <div class="RichText">Other<img data-src="/wrong.jpg"></div></div>
      <div class="AnswerItem" data-zop='{"itemId":123}'><span class="AuthorInfo-name">Correct</span>
        <time class="ContentItem-time">2026-01-01</time><div class="RichText">Answer<img data-src="/keep.jpg"></div></div>` }))
    await page.goto('https://www.zhihu.com/question/1/answer/123')
    const result = await zhihuAdapter.extractArticle(page, context)
    assert.equal(result.author, 'Correct')
    assert.equal(result.date, '2026-01-01')
    assert.match(result.contentHtml, /Answer/)
    assert.deepEqual(result.images, ['https://www.zhihu.com/keep.jpg'])
    await page.goto('https://www.zhihu.com/question/1/answer/12')
    await assert.rejects(zhihuAdapter.extractArticle(page, context), /target answer not found/)
  } finally {
    await page.close()
  }
})

test('ambiguous, hidden and sidebar candidates cannot replace the requested body', { skip }, async () => {
  const page = await browser.newPage()
  const ctx = { config: testConfig(), platformId: 'generic' as const, platformConfig: PLATFORMS.generic }
  try {
    await page.setContent(`<main><h1>Target</h1><p>Original</p><article hidden>Stale</article>
      <aside><article><h1>Related</h1><p>Wrong</p></article></aside></main>`)
    const article = await configAdapter.extractArticle(page, ctx)
    assert.equal(article.title, 'Target')
    assert.match(article.contentHtml, /Original/)
    assert.doesNotMatch(article.contentHtml, /Wrong|Stale/)
    await page.setContent(`<main><h1>Target</h1><p>Original</p></main>
      <div><article><p>Wrong</p></article></div>`)
    const primary = await configAdapter.extractArticle(page, ctx)
    assert.match(primary.contentHtml, /Original/)
    assert.doesNotMatch(primary.contentHtml, /Wrong/)
    await page.setContent('<article><h1>A</h1></article><article><h1>B</h1></article>')
    await assert.rejects(configAdapter.extractArticle(page, ctx), /ambiguous/)
  } finally {
    await page.close()
  }
})

test('Zhihu initial data retains unquoted large answer IDs', { skip }, async () => {
  const page = await browser.newPage()
  const id = '2129810628533440681'
  try {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html',
      body: `<script id="js-initialData">{"answers":[{"id":${id},"questionId":1}]}</script>` }))
    await page.goto('https://www.zhihu.com/question/1')
    assert.deepEqual(await zhihuAdapter.extractList?.(page, {
      config: testConfig(), platformId: 'zhihu', platformConfig: PLATFORMS.zhihu,
    }), [`https://www.zhihu.com/question/1/answer/${id}`])
  } finally {
    await page.close()
  }
})

test('platform config keeps per-platform media and list rules', async () => {
  assert.ok(PLATFORMS.x.article_patterns.length > 0)
  assert.ok(PLATFORMS.reddit.list_patterns.length > 0)
})

test('articleImages reads srcset and picture sources', { skip }, async () => {
  const page = await browser.newPage()
  try {
    await page.setContent(
      '<div id="content"><img srcset="small.jpg 1x, large.jpg 2x"><picture><source srcset="photo-640.jpg 640w, photo-1280.jpg 1280w"><img src="placeholder.jpg"></picture></div>',
    )
    const images = articleImages(await page.locator('#content').innerHTML(), 'https://example.com/post/')
    assert.deepEqual(images, [
      'https://example.com/post/large.jpg',
      'https://example.com/post/photo-1280.jpg',
    ])
  } finally {
    await page.close()
  }
})

test('Zhihu adapter reads selectors from platform config', { skip }, async () => {
  const config = testConfig()
  const page = await browser.newPage()
  try {
    await page.setContent(
      '<h1 class="custom-title">Custom Title</h1><span class="custom-author">Custom Author</span><span class="custom-date">2026-02-03</span><div class="custom-content"><p>Custom body.</p></div>',
    )
    const article = await zhihuAdapter.extractArticle(page, {
      config,
      platformConfig: {
        ...PLATFORMS.zhihu,
        article_selector: '.custom-content',
        title_selector: '.custom-title',
        author_selector: '.custom-author',
        date_selector: '.custom-date',
        wait_selector: '.custom-content',
      },
      platformId: 'zhihu',
    })
    assert.equal(article.title, 'Custom Title')
    assert.equal(article.author, 'Custom Author')
    assert.equal(article.date, '2026-02-03')
    assert.match(article.contentHtml, /Custom body/)
  } finally {
    await page.close()
  }
})

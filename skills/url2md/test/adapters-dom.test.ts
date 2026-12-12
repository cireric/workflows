import test from 'node:test'
import assert from 'node:assert/strict'
import { findChromePath } from '../src/browser/manager.ts'
import { redditAdapter } from '../src/platforms/reddit.ts'
import { offlineBrowser, testConfig } from './helpers.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'

const skip = !findChromePath()

test('reddit adapter extracts post and top-level comments', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(
      `<shreddit-post author="alice"><div slot="title">A post</div><time datetime="2026-01-01">Jan 1</time><div slot="text-body"><div class="md"><p>Hello <b>world</b></p></div></div></shreddit-post><shreddit-comment author="bob"><div slot="comment">Nice post</div></shreddit-comment>`,
    )
    const config = testConfig()
    const article = await redditAdapter.extractArticle(page, {
      config,
      platformConfig: PLATFORMS.reddit,
      platformId: 'reddit',
    })
    assert.equal(article.title, 'A post')
    assert.equal(article.author, 'u/alice')
    assert.match(article.contentHtml, /<p>Hello <b>world<\/b><\/p>/)
    assert.match(article.contentHtml, /u\/bob/)
    assert.match(article.contentHtml, /Nice post/)
    assert.equal(article.fidelity, 'partial')
    assert.ok(article.warnings?.includes('reddit_comments_plain_text'))
  } finally {
    await browser.close()
  }
})

test('reddit adapter extracts subreddit list links', { skip }, async () => {
  const browser = await offlineBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(
      '<a href="https://www.reddit.com/r/test/comments/abc/post/">A</a><a href="https://www.reddit.com/r/test/comments/def/post/">B</a><a href="https://example.com/comments/x">Bad</a>',
    )
    const config = testConfig()
    assert.ok(redditAdapter.extractList)
    const links = await redditAdapter.extractList(page, {
      config,
      platformConfig: PLATFORMS.reddit,
      platformId: 'reddit',
    })
    assert.deepEqual(links, [
      'https://www.reddit.com/r/test/comments/abc/post/',
      'https://www.reddit.com/r/test/comments/def/post/',
    ])
  } finally {
    await browser.close()
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { adapterFor, detectPlatform, isArticlePage, isListPage } from '../src/platforms/index.ts'
import { PLATFORM_IDS } from '../src/config/schema.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'
import { validatePlatformPatterns } from '../src/platforms/patterns.ts'
import { filterArticleLinks } from '../src/app.ts'

test('detects platforms from URL patterns', async () => {
  const cases: Array<[string, string]> = [
    ['https://mp.weixin.qq.com/s/abc', 'wechat'],
    ['https://mp.weixin.qq.com/s?__biz=MzA1&mid=123&idx=1&sn=abc', 'wechat'],
    ['https://example.com/?u=https://x.com/user/status/123', 'generic'],
    ['https://notwechat.com/mp.weixin.qq.com/s/abc', 'generic'],
    ['https://old.reddit.com/r/test/comments/abc/post/', 'reddit'],
    ['https://zhuanlan.zhihu.com/p/123', 'zhihu'],
    ['https://www.zhihu.com/question/440957405', 'zhihu'],
    ['https://www.zhihu.com/question/440957405/answer/2635902729', 'zhihu'],
    ['https://www.jianshu.com/p/abc', 'jianshu'],
    ['https://www.bilibili.com/read/cv123', 'bilibili'],
    ['https://sspai.com/post/123', 'sspai'],
    ['https://www.reddit.com/r/test/comments/abc/post/', 'reddit'],
    ['https://x.com/user/status/123', 'x'],
    ['https://x.com/yusen/article/2135264449074450534', 'x'],
    ['https://x.com/i/article/2135264449074450534', 'x'],
    ['https://twitter.com/yusen/article/2135264449074450534', 'x'],
    ['https://example.com/post', 'generic'],
  ]
  for (const [url, expected] of cases) {
    assert.equal(detectPlatform(new URL(url)), expected, url)
  }
})

test('question URLs are list pages, answer URLs are article pages', async () => {
  const question = new URL('https://www.zhihu.com/question/440957405')
  const answer = new URL('https://www.zhihu.com/question/440957405/answer/2635902729')
  assert.equal(isListPage(question, PLATFORMS.zhihu), true)
  assert.equal(isArticlePage(question, PLATFORMS.zhihu), false)
  assert.equal(isArticlePage(answer, PLATFORMS.zhihu), true)
})


test('validates platform regex at config load time', async () => {
  const broken = {
    ...PLATFORMS,
    wechat: { ...PLATFORMS.wechat, article_patterns: ['['] },
  }
  const errors = validatePlatformPatterns(broken)
  assert.equal(errors.length, 1)
  assert.match(errors[0] ?? '', /wechat\.article_patterns\[0\] invalid regex/)
})


test('reddit subreddit list and comment links use the right page types', async () => {
  for (const url of [
    'https://www.reddit.com/r/test/',
    'https://www.reddit.com/r/test/?sort=top',
    'https://www.reddit.com/r/test/top/',
    'https://www.reddit.com/r/test/hot?sort=new',
    'https://www.reddit.com/r/test/best/',
  ]) {
    assert.equal(isListPage(new URL(url), PLATFORMS.reddit), true, url)
  }
  assert.deepEqual(
    filterArticleLinks(
      [
        'https://www.reddit.com/r/test/comments/abc/post/',
        'https://www.reddit.com/r/test/',
        'https://example.com/r/test/comments/abc/post/',
      ],
      PLATFORMS.reddit,
    ).map((url) => url.toString()),
    ['https://www.reddit.com/r/test/comments/abc/post/'],
  )
})

test('list pagination URLs are not accepted as article links', async () => {
  assert.deepEqual(
    filterArticleLinks(
      [
        'https://zhuanlan.zhihu.com/p/?page=2',
        'https://zhuanlan.zhihu.com/p/123',
        'https://zhuanlan.zhihu.com/p/123?utm_source=feed',
      ],
      PLATFORMS.zhihu,
    ).map((url) => url.toString()),
    ['https://zhuanlan.zhihu.com/p/123'],
  )
})

test('every platform resolves to an adapter that handles its page types', () => {
  for (const id of PLATFORM_IDS) {
    const adapter = adapterFor(id)
    assert.equal(typeof adapter.extractArticle, 'function', id)
    if (PLATFORMS[id].list_patterns.length > 0) {
      assert.equal(typeof adapter.extractList, 'function', `${id} declares list pages but has no extractList`)
    }
  }
})

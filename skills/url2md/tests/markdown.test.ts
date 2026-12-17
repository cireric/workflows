import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { htmlToMarkdown } from '../src/extract/html-to-markdown.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'
import { pickSrcset } from '../src/extract/dom.ts'

test('htmlToMarkdown preserves structure and strips page noise', async () => {
  const fragment = await readFile(new URL('./fixtures/article-fragment.html', import.meta.url), 'utf8')
  const generic = {
    ...PLATFORMS.generic,
    noise_html_patterns: ['<div[^>]*class="[^"]*recommend[^"]*"[^>]*>.*?</div>'],
    tail_noise_markers: ['相关推荐'],
  }
  const result = htmlToMarkdown(fragment, {
    baseUrl: 'https://example.com/post',
    platform: generic,
    tailScanLines: 30,
  })
  const markdown = result.markdown
  assert.match(markdown, /# Fixture Title/)
  assert.match(markdown, /\*\*world\*\*/)
  assert.match(markdown, /\[relative link\]\(https:\/\/example\.com\/relative\)/)
  assert.match(markdown, /!\[Real image\]\(https:\/\/example\.com\/real\.jpg\)/)
  assert.match(markdown, /!\[Srcset image\]\(https:\/\/example\.com\/large\.jpg\)/)
  assert.match(markdown, /```ts\nconst answer: number = 42\n```/)
  assert.match(markdown, /\| A\s+\| B\s+\|/)
  assert.doesNotMatch(markdown, /Recommended noise/)
  assert.doesNotMatch(markdown, /相关推荐/)
  assert.doesNotMatch(markdown, /window\.bad/)
})

test('htmlToMarkdown rewrites images to a local map', async () => {
  const fragment = await readFile(new URL('./fixtures/article-fragment.html', import.meta.url), 'utf8')
  const result = htmlToMarkdown(fragment, {
    baseUrl: 'https://example.com/post',
    platform: PLATFORMS.generic,
    imageMap: { 'https://example.com/real.jpg': 'images/abc/img_001.jpg' },
  })
  assert.match(result.markdown, /!\[Real image\]\(images\/abc\/img_001\.jpg\)/)
})

test('tail markers only match standalone noise lines and skip code fences', async () => {
  const platform = { ...PLATFORMS.generic, tail_noise_markers: ['广告'] }
  const result = htmlToMarkdown(
    '<p>第一段正文。</p><p>本文讨论广告行业的发展与监管。</p><pre><code>广告\n代码内容</code></pre><p>广告</p><p>尾部噪声</p>',
    { baseUrl: 'https://example.com/post', platform, tailScanLines: 30 },
  )
  assert.match(result.markdown, /广告行业的发展与监管/)
  assert.match(result.markdown, /代码内容/)
  assert.doesNotMatch(result.markdown, /尾部噪声/)
  assert.equal(result.truncatedTail, '广告')
})

test('token-aware ad noise does not delete class="header" content', async () => {
  const result = htmlToMarkdown(
    '<div class="header"><p>Keep this intro</p></div><p>Body paragraph.</p>',
    { baseUrl: 'https://example.com/post', platform: PLATFORMS.wechat },
  )
  assert.match(result.markdown, /Keep this intro/)
  assert.match(result.markdown, /Body paragraph/)
})

test('srcset picks the largest candidate', () => {
  assert.equal(pickSrcset('small.jpg 1x, large.jpg 2x'), 'large.jpg')
  assert.equal(pickSrcset('640w.jpg 640w, 1280w.jpg 1280w'), '1280w.jpg')
  assert.equal(pickSrcset(''), '')
})

test('picture source is used when the img only has a placeholder', async () => {
  const result = htmlToMarkdown(
    '<picture><source srcset="https://example.com/small.jpg 1x, https://example.com/large.jpg 2x"><img src="data:image/gif;base64,placeholder" alt="Picture"></picture>',
    { baseUrl: 'https://example.com/post', platform: PLATFORMS.generic },
  )
  assert.match(result.markdown, /!\[Picture\]\(https:\/\/example\.com\/large\.jpg\)/)
})

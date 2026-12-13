import type { Page } from 'playwright-core'
import type { Article, ExtractContext, PlatformAdapter } from '../types.ts'
import { cleanText, escapeHtml, waitForSelector } from '../extract/dom.ts'
import { ExtractError } from '../errors.ts'
import { definePlatform } from './define.ts'

interface RedditPost {
  title: string
  author: string
  date: string
  bodyHtml: string
  comments: Array<{ author: string; text: string }>
  url: string
}

function authorBlocks(comments: Array<{ author: string; text: string }>): string {
  return comments
    .filter((comment) => comment.text.trim())
    .map(
      (comment) =>
        `<p><strong>${escapeHtml(comment.author)}</strong></p><p>${escapeHtml(comment.text)}</p>`,
    )
    .join('\n<hr>\n')
}

async function extractArticle(page: Page, context: ExtractContext): Promise<Article> {
  const postSelector = context.platformConfig.article_selector
  if (!postSelector) throw new ExtractError('reddit article_selector missing')
  await waitForSelector(page, context.platformConfig.wait_selector || postSelector)
  const titleSelector = context.platformConfig.title_selector
  const authorSelector = context.platformConfig.author_selector
  const dateSelector = context.platformConfig.date_selector
  const data = await page.evaluate(
    ({ postSelector, titleSelector, authorSelector, dateSelector }): RedditPost | null => {
      const post = document.querySelector(postSelector)
      if (!post) return null
      const title =
        post.querySelector(titleSelector)?.textContent ??
        post.querySelector("[slot='title']")?.textContent ??
        ''
      const author =
        post.getAttribute('author') ?? post.querySelector(authorSelector)?.textContent ?? ''
      const time = post.querySelector(dateSelector) ?? post.querySelector('time')
      const body =
        post.querySelector("[slot='text-body'] .md") ??
        post.querySelector("[slot='text-body']")
      const comments = Array.from(document.querySelectorAll('shreddit-comment'))
        .filter((comment) => !comment.parentElement?.closest('shreddit-comment'))
        .map((comment) => {
          const content = comment.querySelector("[slot='comment']")
          return {
            author: `u/${comment.getAttribute('author') ?? '?'}`,
            text: content?.textContent ?? '',
          }
        })
      return {
        title,
        author: author ? `u/${author}` : '',
        date: time?.getAttribute('datetime') ?? time?.textContent ?? '',
        bodyHtml: body?.innerHTML ?? '',
        comments,
        url: location.href.split('?')[0] ?? location.href,
      }
    },
    { postSelector, titleSelector, authorSelector, dateSelector },
  )
  if (!data) throw new ExtractError('reddit post not found')
  const commentsHtml = authorBlocks(data.comments)
  return {
    title: cleanText(data.title),
    author: cleanText(data.author),
    date: cleanText(data.date),
    url: data.url,
    contentHtml: data.bodyHtml + (commentsHtml ? `\n<hr>\n${commentsHtml}` : ''),
    images: [],
    warnings: ['reddit_comments_plain_text', 'reddit_media_not_captured'],
    fidelity: 'partial',
  }
}

async function extractList(page: Page, context: ExtractContext): Promise<string[]> {
  const selector = context.platformConfig.list_link_selector || "a[href*='/comments/']"
  const hrefs = await page
    .locator(selector)
    .evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href))
  const result = new Set<string>()
  for (const href of hrefs) {
    try {
      const url = new URL(href)
      const host = url.hostname.toLowerCase().replace(/^www\./, '')
      if (host !== 'reddit.com' && !host.endsWith('.reddit.com')) continue
      if (!url.pathname.includes('/comments/')) continue
      result.add(url.toString())
    } catch {
      // Ignore malformed links.
    }
  }
  return [...result]
}

export const redditAdapter: PlatformAdapter = { extractArticle, extractList }

export const reddit = definePlatform(redditAdapter, {
  name: 'Reddit',
  article_patterns: ['reddit\\.com/(?:r/[^/]+/)?comments/\\w+'],
  list_patterns: ['reddit\\.com/r/[^/]+/?(?:(?:hot|new|top|best|rising|controversial)/?)?(?:\\?.*)?$'],
  article_selector: 'shreddit-post',
  title_selector: "shreddit-post [slot='title'], shreddit-post h1",
  author_selector: "[slot='authorName']",
  date_selector: 'shreddit-post time',
  list_link_selector: "a[href*='/comments/']",
  needs_scroll: true,
  wait_selector: 'shreddit-post',
  tail_noise_markers: ['Reddit Inc ©', '使用 Reddit', '帮助 Reddit', '广告'],
})

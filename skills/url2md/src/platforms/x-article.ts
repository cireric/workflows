import type { Page } from 'playwright-core'
import type { Article } from '../types.ts'
import { articleImages, cleanText, waitForSelector } from '../extract/dom.ts'
import { ExtractError } from '../errors.ts'
import { assertPageAccessible } from '../browser/guards.ts'

const ARTICLE_PATH = /^\/[^/]+\/article\/(\d+)(?:\/|$)/

/** X 独立长文 ID；与推文 status ID 不同，不能互相代入。 */
export function articleIdFromUrl(value: string): string {
  return URL.canParse(value) ? ARTICLE_PATH.exec(new URL(value).pathname)?.[1] ?? '' : ''
}

export interface XStandaloneArticleOptions {
  articleId: string
  pageUrl?: string
}

/** 从独立长文页（/<用户>/article/<id> 或 /i/article/<id>）提取文章。 */
export async function buildXStandaloneArticle(
  page: Page, options: XStandaloneArticleOptions,
): Promise<Article> {
  const snapshot = await page.evaluate(() => {
    const title = document.querySelector('[data-article-part="title"]') ?? document.querySelector('h1')
    const byline = document.querySelector('[data-article-part="byline"]')
    const body = document.querySelector('[data-article-part="body"]')
    const bodyRoot = body?.querySelector('[data-article-body-html]') ?? body
    const copy = bodyRoot?.cloneNode(true) as HTMLElement | undefined
    copy?.querySelectorAll('style,script,noscript,template').forEach(node => node.remove())
    const handle = byline?.querySelector('bdi')?.textContent?.trim() ?? ''
    const profile = byline?.querySelector<HTMLAnchorElement>('a[href^="/"]')
    const profileName = profile?.getAttribute('href')?.split('/').filter(Boolean)[0] ?? ''
    const time = byline?.querySelector('time')
    return {
      title: title?.textContent?.trim() ?? '',
      author: handle || (profileName ? `@${profileName}` : ''),
      date: time?.getAttribute('datetime')?.trim() || time?.textContent?.trim() || '',
      contentHtml: copy?.innerHTML ?? '',
      mediaMissing: Boolean(bodyRoot?.querySelector('video,audio')),
    }
  })
  const title = cleanText(snapshot.title)
  if (!title) throw new ExtractError(`x_article_title_not_found: ${options.articleId}`)
  if (!snapshot.contentHtml.trim()) throw new ExtractError(`x_article_body_not_found: ${options.articleId}`)
  const author = cleanText(snapshot.author)
  const pageUrl = options.pageUrl ?? page.url()
  const url = author
    ? `https://x.com/${author.replace(/^@/, '')}/article/${options.articleId}`
    : pageUrl
  const warnings: string[] = []
  if (snapshot.mediaMissing) warnings.push('x_media_missing')
  return {
    title,
    author,
    date: cleanText(snapshot.date),
    url,
    contentHtml: snapshot.contentHtml,
    images: articleImages(snapshot.contentHtml, url),
    warnings,
    fidelity: warnings.length > 0 ? 'partial' : 'full',
  }
}

/** 等待独立长文正文渲染后提取；正文未出现时返回专门错误。 */
export async function extractXArticle(page: Page, articleId: string): Promise<Article> {
  const ready = await waitForSelector(page, '[data-article-part="body"]').then(() => true, () => false)
  await assertPageAccessible(page)
  if (!ready) throw new ExtractError(`x_article_not_found: ${articleId}`)
  return buildXStandaloneArticle(page, { articleId, pageUrl: page.url() })
}

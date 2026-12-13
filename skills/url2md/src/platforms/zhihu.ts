import type { Page } from 'playwright-core'
import type { Article, ExtractContext, PlatformAdapter } from '../types.ts'
import { articleImages, cleanText, waitForSelector } from '../extract/dom.ts'
import { ExtractError } from '../errors.ts'
import { definePlatform } from './define.ts'
import { configAdapter } from './generic.ts'

const ANSWER_PATH = /^\/question\/(\d+)\/answer\/(\d+)\/?$/

export function questionId(url: string): string | undefined {
  return /^\/question\/(\d+)\/?$/.exec(new URL(url).pathname)?.[1]
}

export function filterAnswerUrls(urls: string[], qid: string): string[] {
  const result = new Set<string>()
  for (const raw of urls) {
    if (!URL.canParse(raw)) continue
    const url = new URL(raw)
    if (!/^(www\.)?zhihu\.com$/.test(url.hostname) || !/^https?:$/.test(url.protocol)) continue
    const match = ANSWER_PATH.exec(url.pathname)
    if (match?.[1] === qid) result.add(`https://www.zhihu.com/question/${qid}/answer/${match[2]}`)
  }
  return [...result]
}

export function mergeAnswerUrls(domUrls: string[], dataUrls: string[]): string[] {
  return [...new Set([...domUrls, ...dataUrls])]
}

async function initialAnswerUrls(page: Page, qid: string): Promise<string[]> {
  const text = await page.evaluate(() =>
    document.querySelector('script#js-initialData, script[data-initial-state]')?.textContent ?? '',
  )
  const ids = new Set<string>()
  if (!text) return []
  try {
    // Node's JSON reviver exposes the original digits before IEEE-754 rounding.
    JSON.parse(text, (_key: string, value: unknown, context?: { source?: string }) => {
      if (typeof value === 'number' && !Number.isSafeInteger(value)) return context?.source
      if (value && typeof value === 'object' && 'id' in value) {
        const record = value as Record<string, unknown>
        const question = record.question as { id?: unknown } | undefined
        if (String(question?.id ?? record.questionId ?? record.question_id) === qid && /^\d+$/.test(String(value.id))) {
          ids.add(String(value.id))
        }
      }
      return value
    })
  } catch (error) {
    if (error instanceof SyntaxError) return []
    throw error
  }
  return [...ids].map(id => `https://www.zhihu.com/question/${qid}/answer/${id}`)
}

async function extractList(page: Page, context: ExtractContext): Promise<string[]> {
  const qid = questionId(page.url())
  if (!qid) return configAdapter.extractList?.(page, context) ?? []
  const fromData = await initialAnswerUrls(page, qid)
  const selector = context.platformConfig.list_link_selector
  if (!fromData.length) await waitForSelector(page, selector)
  const hrefs = await page.locator(selector).evaluateAll(links => links.map(link => (link as HTMLAnchorElement).href))
  return mergeAnswerUrls(filterAnswerUrls(hrefs, qid), fromData)
}

async function extractArticle(page: Page, context: ExtractContext): Promise<Article> {
  const path = new URL(context.requestedUrl ?? page.url()).pathname
  const target = ANSWER_PATH.exec(path)
  if (!target) {
    if (path.startsWith('/question/')) throw new ExtractError('zhihu answer URL required')
    return configAdapter.extractArticle(page, context)
  }
  const id = target[2]
  const cfg = context.platformConfig
  await waitForSelector(page, cfg.wait_selector || cfg.article_selector)
  const snapshot = await page.evaluate(({ path, id, cfg }) => {
    if (location.pathname.replace(/\/$/, '') !== path.replace(/\/$/, '')) return null
    const selector = '.AnswerItem, [data-answer-id], [itemtype$="/Answer"]'
    const answers = Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter(node => !node.closest('[hidden], [aria-hidden="true"]') && node.getClientRects().length)
    const identity = (node: Element) => node.getAttribute('data-answer-id') ||
      /"itemId"\s*:\s*"?(\d+)"?\s*[,}]/.exec(node.getAttribute('data-zop') ?? '')?.[1]
    let matches = answers.filter(node => identity(node) === id)
    if (!matches.length) {
      matches = answers.filter(node => !identity(node) && Array.from(node.querySelectorAll(
        'meta[itemprop="url"], .ContentItem-time a[href], a[itemprop="url"]',
      )).some(link => {
        if (link.closest(selector) !== node || link.closest('.RichText')) return false
        const href = link.getAttribute('content') || link.getAttribute('href')
        if (!href || !URL.canParse(href, location.href)) return false
        const url = new URL(href, location.href)
        return url.origin === location.origin && url.pathname === location.pathname
      }))
    }
    if (matches.length !== 1) return null
    const answer = matches[0]
    const content = cfg.article_selector.split(',').map(s => answer.querySelector<HTMLElement>(s.trim()))
      .find(node => node && node.closest(selector) === answer && node.getClientRects().length)
    if (!content) return null
    return {
      title: document.querySelector<HTMLElement>(cfg.title_selector)?.innerText || document.title,
      author: answer.querySelector<HTMLElement>(cfg.author_selector)?.innerText || '',
      date: answer.querySelector<HTMLElement>(cfg.date_selector)?.innerText || '',
      url: location.href, contentHtml: content.innerHTML,
    }
  }, { path, id, cfg })
  if (!snapshot) throw new ExtractError(`zhihu target answer not found: ${id}`)
  const title = cleanText(snapshot.title).replace(/\s*-\s*知乎$/, '')
  if (!title) throw new ExtractError('zhihu title not found')
  return {
    ...snapshot, title, author: cleanText(snapshot.author), date: cleanText(snapshot.date),
    images: articleImages(snapshot.contentHtml, snapshot.url),
  }
}

export const zhihuAdapter: PlatformAdapter = { extractArticle, extractList }

export const zhihu = definePlatform(zhihuAdapter, {
  name: '知乎',
  article_patterns: ['zhuanlan\\.zhihu\\.com/p/', 'zhihu\\.com/question/\\d+/answer/\\d+'],
  list_patterns: [
    'zhuanlan\\.zhihu\\.com/p/\\?page=',
    'zhihu\\.com/people/.*/posts',
    'zhihu\\.com/question/\\d+/?(?:[?#]|$)',
  ],
  article_selector: '.Post-RichText, .RichText, .RichContent-inner',
  title_selector: 'h1.QuestionHeader-title, .Post-Title, .ContentItem-title, h1.Post-Title',
  author_selector: '.AuthorInfo-name, .UserLink-author',
  date_selector: '.ContentItem-time, .Post-Time',
  list_link_selector: "a[href*='/p/'], a[href*='/answer/']",
  wait_selector: '.Post-RichText, .RichText',
  tail_noise_markers: [
    '你也可以继续阅读',
    '强烈推荐你看看',
    '相关推荐',
    '猜你喜欢',
    '为你推荐',
    '热门推荐',
    '广告',
    '推广',
    '赞助',
    '商务合作',
    '扫码关注',
    '长按关注',
    '阅读原文',
    '点击阅读原文',
    '转载请联系',
  ],
  wait_until: 'networkidle',
})

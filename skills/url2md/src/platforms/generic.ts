import type { Page } from 'playwright-core'
import { definePlatform } from './define.ts'
import { ExtractError } from '../errors.ts'
import type { Article, ExtractContext, PlatformAdapter } from '../types.ts'
import { articleImages, cleanText, waitForSelector } from '../extract/dom.ts'

async function extractArticle(page: Page, context: ExtractContext): Promise<Article> {
  const config = context.platformConfig
  if (!config.article_selector) throw new ExtractError('article_selector missing')
  await waitForSelector(page, config.wait_selector || config.article_selector)
  const snapshot = await page.evaluate(({ cfg, generic }) => {
    const excluded = 'aside,nav,[hidden],[aria-hidden="true"],[role="navigation"],[role="complementary"],.sidebar,.related,.recommend,.recommendations'
    const usable = (node: HTMLElement) => !node.closest(excluded) && node.getClientRects().length &&
      getComputedStyle(node).visibility !== 'hidden'
    const mains = generic ? Array.from(document.querySelectorAll<HTMLElement>('main,[role="main"]')).filter(usable) : []
    const inScope = (node: HTMLElement) => usable(node) && (!mains.length || mains.some(main => main.contains(node)))
    let content: HTMLElement | undefined
    for (const selector of cfg.article_selector.split(',')) {
      const candidates = selector.trim() === 'main' && generic ? mains :
        Array.from(document.querySelectorAll<HTMLElement>(selector.trim())).filter(inScope)
      if (!candidates.length) continue
      if (candidates.length === 1) content = candidates[0]
      else {
        const titled = candidates.filter(node => Array.from(node.querySelectorAll('h1')).some(usable))
        if (titled.length !== 1) throw new Error('ambiguous article containers')
        content = titled[0]
      }
      break
    }
    if (!content) return null
    const metadata = (selector: string) => {
      if (!selector) return ''
      const local = Array.from(content.querySelectorAll<HTMLElement>(selector)).find(usable)
      if (local) return local.innerText
      const external = Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter(node => inScope(node) && !node.closest('article'))
      return external.length === 1 ? external[0].innerText : ''
    }
    const meta = (keys: string[]) => {
      for (const key of keys) {
        const value = document.querySelector<HTMLMetaElement>(`meta[property="${key}"],meta[name="${key}"]`)?.content
        if (value) return value
      }
      return ''
    }
    const copy = content.cloneNode(true) as HTMLElement
    for (const node of copy.querySelectorAll(excluded)) node.remove()
    return {
      title: metadata(cfg.title_selector) || document.title,
      author: metadata(cfg.author_selector) || meta(['author', 'article:author', 'og:article:author']),
      date: metadata(cfg.date_selector) || meta(['article:published_time', 'og:article:published_time']),
      url: location.href, contentHtml: copy.innerHTML,
    }
  }, { cfg: config, generic: context.platformId === 'generic' })
  if (!snapshot) throw new ExtractError(`content not found: ${config.article_selector}`)
  const title = cleanText(snapshot.title)
  if (!title) throw new ExtractError('title not found')
  return {
    ...snapshot, title, author: cleanText(snapshot.author), date: cleanText(snapshot.date),
    images: articleImages(snapshot.contentHtml, snapshot.url),
  }
}

async function extractList(page: Page, context: ExtractContext): Promise<string[]> {
  const selector = context.platformConfig.list_link_selector || 'a'
  return page.locator(selector).evaluateAll(elements =>
    elements.map(element => (element as HTMLAnchorElement).href).filter(Boolean),
  )
}

export const configAdapter: PlatformAdapter = { extractArticle, extractList }

export const generic = definePlatform(configAdapter, {
  name: '通用网页',
  article_selector: 'article, main, .content, .post, .entry',
  title_selector: 'h1, .title, .post-title',
  author_selector: '.author, .byline',
  date_selector: '.date, .time, .published',
  tail_noise_markers: [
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
    '文档信息',
    '版权声明',
    '转载请联系',
  ],
})

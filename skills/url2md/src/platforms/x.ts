import type { Page } from 'playwright-core'
import type { Article, ExtractContext, PlatformAdapter } from '../types.ts'
import { cleanText } from '../extract/dom.ts'
import { ExtractError, isAccessRestricted } from '../errors.ts'
import { assertPageAccessible } from '../browser/guards.ts'
import { definePlatform } from './define.ts'
import { articleIdFromUrl, extractXArticle } from './x-article.ts'

const META_ENDPOINT = 'https://cdn.syndication.twimg.com/tweet-result'
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const STATUS_PATH = /^\/[^/]+\/status\/(\d+)(?:\/|$)/

/** 公开推文元数据（cdn.syndication 通道），不依赖登录态。 */
export interface XMeta {
  id: string
  name: string
  handle: string
  createdAt: string
  text: string
  articleId: string
  articleTitle: string
}

export interface XTweetBlock {
  kind: 'tweet'
  name: string
  handle: string
  date: string
  html: string
  images: string[]
}

export type XBlock =
  | { kind: 'heading'; level: number; html: string }
  | { kind: 'paragraph'; html: string }
  | { kind: 'quote'; html: string }
  | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'image'; src: string }
  | XTweetBlock

export interface XDom {
  title: string
  tweetText: string
  name: string
  handle: string
  date: string
  blocks: XBlock[]
  hasArticleBody: boolean
  truncated: boolean
  mediaMissing: boolean
}

export function statusIdFromUrl(value: string): string {
  return URL.canParse(value) ? STATUS_PATH.exec(new URL(value).pathname)?.[1] ?? '' : ''
}

export async function fetchXMeta(
  id: string, fetcher: typeof fetch = fetch, blockedOrigins?: Set<string>,
): Promise<XMeta | undefined> {
  const origin = new URL(META_ENDPOINT).origin
  if (blockedOrigins?.has(origin)) return undefined
  try {
    const response = await fetcher(`${META_ENDPOINT}?id=${id}&lang=zh&token=a`, {
      headers: { 'user-agent': DESKTOP_UA, accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    })
    if (isAccessRestricted(response.status)) blockedOrigins?.add(origin)
    if (!response.ok) {
      await response.body?.cancel()
      return undefined
    }
    const raw = (await response.json()) as Record<string, unknown>
    if (raw['__typename'] !== 'Tweet') return undefined
    const user = (raw['user'] ?? {}) as { name?: string; screen_name?: string }
    const article = (raw['article'] ?? {}) as { rest_id?: string; title?: string }
    return {
      id,
      name: cleanText(user.name ?? ''),
      handle: user.screen_name ? `@${user.screen_name}` : '',
      createdAt: cleanText(typeof raw['created_at'] === 'string' ? raw['created_at'] : ''),
      text: typeof raw['text'] === 'string' ? raw['text'].trim() : '',
      articleId: cleanText(article.rest_id ?? ''),
      articleTitle: cleanText(article.title ?? ''),
    }
  } catch {
    // 元数据通道失败时退回 DOM 数据，由调用方记录 x_meta_unavailable。
    return undefined
  }
}

/** Runs in the page for both readiness and extraction. Quoted posts own their links. */
function findFocal(id: string): HTMLAnchorElement | null {
  let match: HTMLAnchorElement | null = null
  for (const link of document.querySelectorAll<HTMLAnchorElement>('article a[href]')) {
    if (!link.querySelector('time') && link.getAttribute('aria-current') !== 'page') continue
    const article = link.closest('article')
    if (!article || article.parentElement?.closest('article') || !article.getClientRects().length) continue
    const href = link.getAttribute('href') ?? ''
    if (!URL.canParse(href, 'https://x.com')) continue
    const url = new URL(href, 'https://x.com')
    if (!/^(?:www\.)?(?:x|twitter)\.com$/.test(url.hostname)) continue
    if (/^\/[^/]+\/status\/(\d+)\/?$/.exec(url.pathname)?.[1] !== id) continue
    if (link.closest('[data-testid="tweetText"],p,blockquote,[role="link"]')) continue
    if (match && match.closest('article') !== article) return null
    match ??= link
  }
  return match
}

/** 从 status 页提取焦点推文（含内嵌 X Article 与引用推文）的块结构。 */
export async function extractXDom(page: Page, statusId: string): Promise<XDom | undefined> {
  const handle = await page.evaluateHandle(findFocal, statusId)
  return handle.evaluate((permalink): XDom | undefined => {
    const focal = permalink?.closest('article')
    if (!focal?.isConnected) return undefined
    const tweetDateRe =
      /^(?:\d{1,2}月\d{1,2}日|\d{4}年\d{1,2}月\d{1,2}日|\d+\s*(?:秒|分钟|小时|天|周)\s*前|\d{1,2}\/\d{1,2})$/
    const chromeLineRe = /^(?:显示更多|Show more|查看媒体|显示翻译|翻译|Translate)$/
    const readingTimeRe = /^\d+\s*分钟阅读$/
    const encodeHtml = (value: string): string =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/\n/g, '<br>')
    const largeImage = (src: string): string => src.replace(/([?&]name=)(?:small|medium)/, '$1large')

    const inlineHtml = (root: Element): string => {
      let out = ''
      let strong = 0
      let em = 0
      const walk = (node: Node): void => {
        if (node.nodeType === 3) {
          out += encodeHtml(node.nodeValue ?? '')
          return
        }
        if (node.nodeType !== 1) return
        const element = node as Element
        const tag = element.tagName
        if (/^(?:DIV|P|LI)$/.test(tag)) {
          if (out && !out.endsWith('<br>')) out += '<br>'
          Array.from(element.childNodes).forEach(walk)
          return
        }
        if (tag === 'BR') {
          out += '<br>'
          return
        }
        if (tag === 'STRONG' || tag === 'B') {
          if (strong === 0) out += '<strong>'
          strong += 1
          Array.from(element.childNodes).forEach(walk)
          strong -= 1
          if (strong === 0) out += '</strong>'
          return
        }
        if (tag === 'EM' || tag === 'I') {
          if (em === 0) out += '<em>'
          em += 1
          Array.from(element.childNodes).forEach(walk)
          em -= 1
          if (em === 0) out += '</em>'
          return
        }
        if (tag === 'A') {
          const href = element.getAttribute('href') ?? ''
          const absolute = href.startsWith('/') ? `https://x.com${href}` : href
          const label = encodeHtml(element.textContent ?? '')
          out += /^https?:/.test(absolute) && label ? `<a href="${encodeHtml(absolute)}">${label}</a>` : label
          return
        }
        if (tag === 'IMG') return
        Array.from(element.childNodes).forEach(walk)
      }
      Array.from(root.childNodes).forEach(walk)
      return out.replace(/^(?:<br>)+|(?:<br>)+$/g, '')
    }

    const parseTweet = (article: Element): XTweetBlock => {
      const nested = Array.from(article.querySelectorAll('article'))
      const saved = nested.map((node) => (node as HTMLElement).style.display)
      for (const node of nested) node.style.display = 'none'
      const raw = (article as HTMLElement).innerText
      for (const [index, node] of nested.entries()) node.style.display = saved[index] ?? ''
      const lines = raw
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
      const handleIndex = lines.findIndex((line) => /^@[A-Za-z0-9_]+$/.test(line))
      const name = handleIndex > 0 ? (lines[0] ?? '') : ''
      const handle = handleIndex >= 0 ? (lines[handleIndex] ?? '') : ''
      let cursor = handleIndex + 1
      let date = ''
      if (cursor < lines.length && tweetDateRe.test(lines[cursor] ?? '')) {
        date = lines[cursor] ?? ''
        cursor += 1
      }
      const body: string[] = []
      for (; cursor < lines.length; cursor += 1) {
        const line = lines[cursor] ?? ''
        if (chromeLineRe.test(line)) break
        body.push(line)
      }
      while (body.length > 0 && /^[\d.,]+(?:万|K|M|亿)?$/.test(body[body.length - 1] ?? '')) body.pop()
      const images = Array.from(
        new Set(
          Array.from(article.querySelectorAll('img'))
            .map((image) => largeImage(image.currentSrc || image.src))
            .filter((src) => /\/media\//.test(src)),
        ),
      )
      const text = body.map(line => encodeHtml(line.replace(/[ \t]*(?:显示更多|Show more)$/, ''))).join('<br>')
      const header = `${encodeHtml(name)}${handle ? `（${encodeHtml(handle)}）` : ''}${date ? ` · ${encodeHtml(date)}` : ''}`
      return {
        kind: 'tweet',
        name,
        handle,
        date,
        html: `<p><strong>${header}</strong></p><p>${text}</p>`,
        images,
      }
    }

    const own = (node: Element) => node.closest('article') === focal
    const heading = Array.from(focal.querySelectorAll('h1')).find(own)
    let articleRoot: Element | null = heading?.parentElement ?? null
    while (articleRoot && articleRoot !== focal && !articleRoot.querySelector('style')) {
      articleRoot = articleRoot.parentElement
    }
    if (articleRoot === focal) articleRoot = null

    const blocks: XBlock[] = []
    let truncated = /(?:显示更多|Show more)\s*$/im.test(focal.innerText)
    let mediaMissing = Boolean(focal.querySelector('video,audio'))
    const domDate = permalink?.querySelector('time')?.dateTime ||
      /\d{4}年\d{1,2}月\d{1,2}日/.exec(permalink?.innerText ?? '')?.[0] || ''
    const rowLines = Array.from(focal.querySelectorAll('div'))
      .filter(element => own(element) && !element.querySelector('article'))
      .map((element) =>
        (element as HTMLElement).innerText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
      )
      .find((lines) => lines.length === 2 && /^@[A-Za-z0-9_]+$/.test(lines[1] ?? ''))
    const domName = rowLines?.[0] ?? ''
    const domHandle = rowLines?.[1] ?? ''

    const isNameRow = (element: Element): boolean => {
      if (element.querySelector('p,h1,h2,h3,blockquote,pre,article')) return false
      const lines = (element as HTMLElement).innerText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
      return (
        lines.length === 2 &&
        /^@[A-Za-z0-9_]+$/.test(lines[1] ?? '') &&
        (lines[0] ?? '').length <= 40
      )
    }

    // Post text is a div/span tree; inline articles keep p-based rich text.
    // Decide by inline children so both shapes are traversed without treating a
    // whole post container as a leaf.
    const INLINE_TAGS = new Set([
      'A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'BUTTON', 'CITE', 'CODE', 'DATA', 'DFN', 'EM',
      'I', 'IMG', 'KBD', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP',
      'TIME', 'U', 'VAR', 'WBR',
    ])
    const inlineOnly = (element: Element): boolean =>
      Array.from(element.children).every((child) => INLINE_TAGS.has(child.tagName))

    const collect = (root: Element, skip?: Element | null): void => {
      for (const child of Array.from(root.children)) {
        if (child === skip || child === permalink) continue
        const tag = child.tagName
        if (['STYLE', 'SCRIPT', 'SVG', 'NOSCRIPT'].includes(tag)) continue
        const text = (child as HTMLElement).innerText.trim()
        if (tag === 'ARTICLE') {
          const tweet = parseTweet(child)
          if (/查看媒体/.test(text) && tweet.images.length === 0) mediaMissing = true
          if (/(?:显示更多|Show more)/.test(text)) truncated = true
          blocks.push(tweet)
          continue
        }
        if (isNameRow(child)) continue
        if (!text) {
          const images = tag === 'IMG' ? [child as HTMLImageElement] : child.querySelectorAll('img')
          for (const image of images) {
            const src = largeImage(image.currentSrc || image.src)
            if (/\/media\//.test(src)) blocks.push({ kind: 'image', src })
          }
          continue
        }
        if (tag === 'H1') continue
        if (tag === 'H2' || tag === 'H3' || tag === 'H4') {
          blocks.push({ kind: 'heading', level: Number(tag.slice(1)), html: encodeHtml(text) })
          continue
        }
        if (tag === 'PRE') {
          blocks.push({ kind: 'code', text: (child as HTMLElement).innerText })
          continue
        }
        if (tag === 'P') {
          blocks.push({ kind: 'paragraph', html: inlineHtml(child) })
          continue
        }
        if (tag === 'BLOCKQUOTE') {
          blocks.push({ kind: 'quote', html: inlineHtml(child) })
          continue
        }
        if (tag === 'UL' || tag === 'OL') {
          const items = Array.from(child.children).map((item) => inlineHtml(item))
          blocks.push({ kind: 'list', ordered: tag === 'OL', items })
          continue
        }
        if (tag === 'SECTION' && /关注者|Followers/.test(text)) continue
        if (!inlineOnly(child)) {
          collect(child, skip)
          continue
        }
        if (readingTimeRe.test(text) || chromeLineRe.test(text)) continue
        if (child.matches('[data-engagement-action]')) continue
        if (text.includes('window.__xClientTextFormatters')) continue
        if (/^加入\s*.+?\s*关注者$/.test(text)) continue
        if (/^\d{1,2}:\d{2}/.test(text) && /(?:浏览|Views|views)/.test(text)) continue
        if (/^[\d.,\s万KM亿]+$/.test(text)) continue
        blocks.push({ kind: 'paragraph', html: inlineHtml(child) })
      }
    }

    collect(focal, articleRoot)

    const tweetText = ((): string => {
      const first = blocks.find((block) => block.kind === 'paragraph')
      if (!first || first.kind !== 'paragraph') return ''
      return first.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    })()

    const bodyStart = blocks.length
    if (articleRoot) collect(articleRoot)
    const hasArticleBody = blocks.slice(bodyStart).some(block =>
      block.kind === 'code' || block.kind === 'list' || block.kind === 'quote' ||
      (block.kind === 'paragraph' && block.html.trim()))
    const captured = new Set(blocks.flatMap(block => block.kind === 'image' ? [block.src] : []))
    for (const img of Array.from(focal.querySelectorAll('img')).filter(own)) {
      const src = largeImage(img.currentSrc || img.src)
      if (!/\/media\//.test(src) || captured.has(src)) continue
      captured.add(src)
      blocks.push({ kind: 'image', src })
    }

    return {
      title: (heading?.textContent ?? '').trim(),
      hasArticleBody,
      tweetText,
      name: domName,
      handle: domHandle,
      date: domDate,
      blocks,
      truncated,
      mediaMissing,
    }
  }).finally(() => handle.dispose())
}

function renderBlocks(blocks: XBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.kind) {
        case 'heading':
          return `<h${block.level}>${block.html}</h${block.level}>`
        case 'paragraph':
          return `<p>${block.html}</p>`
        case 'quote':
          return `<blockquote>${block.html}</blockquote>`
        case 'code':
          return `<pre><code>${block.text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')}</code></pre>`
        case 'list':
          return block.ordered
            ? `<ol>${block.items.map((item) => `<li>${item}</li>`).join('')}</ol>`
            : `<ul>${block.items.map((item) => `<li>${item}</li>`).join('')}</ul>`
        case 'image':
          return `<p><img src="${block.src.replace(/"/g, '&quot;')}" alt=""></p>`
        case 'tweet': {
          const media = block.images
            .map((src) => `<p><img src="${src.replace(/"/g, '&quot;')}" alt=""></p>`)
            .join('\n')
          return `<blockquote>${block.html}${media ? `\n${media}` : ''}</blockquote>`
        }
        default:
          return ''
      }
    })
    .join('\n')
}

export interface XBuildOptions {
  statusId: string
  meta?: XMeta
  pageUrl?: string
}

export async function buildXArticle(page: Page, options: XBuildOptions): Promise<Article> {
  const dom = await extractXDom(page, options.statusId)
  if (!dom) throw new ExtractError(`x_focal_tweet_not_found: ${options.statusId}`)

  const meta = options.meta
  const title = meta?.articleTitle || dom.title || dom.tweetText.slice(0, 60).trim()
  if (!title) throw new ExtractError(`x_content_empty: ${options.statusId}`)

  if ((meta?.articleId || dom.title) && !dom.hasArticleBody) {
    throw new ExtractError(`x_structure_mismatch: ${options.statusId}`)
  }
  if (dom.blocks.length === 0) throw new ExtractError(`x_content_empty: ${options.statusId}`)

  const handle = meta?.handle || dom.handle
  const author = handle
  const date = meta?.createdAt || dom.date
  const canonical = handle
    ? `https://x.com/${handle.replace(/^@/, '')}/status/${options.statusId}`
    : options.pageUrl || ''

  const warnings: string[] = []
  if (!meta) warnings.push('x_meta_unavailable')
  if (dom.truncated) warnings.push('x_text_truncated')
  if (dom.mediaMissing) warnings.push('x_media_missing')

  return {
    title,
    author,
    date,
    url: canonical,
    contentHtml: renderBlocks(dom.blocks),
    images: [...new Set(dom.blocks.flatMap(block => {
      if (block.kind === 'tweet') return block.images
      return block.kind === 'image' ? [block.src] : []
    }))],
    warnings,
    fidelity: warnings.length > 0 ? 'partial' : 'full',
  }
}

async function extractArticle(page: Page, context: ExtractContext): Promise<Article> {
  const requested = context.requestedUrl ?? page.url()
  const articleId = articleIdFromUrl(requested)
  if (articleId) {
    if (articleId !== articleIdFromUrl(page.url())) throw new ExtractError('x article changed')
    return extractXArticle(page, articleId)
  }
  const statusId = statusIdFromUrl(requested)
  if (statusId !== statusIdFromUrl(page.url())) throw new ExtractError('x status changed')
  if (!statusId) throw new ExtractError('x status id not found in url')
  const found = await page.waitForFunction(findFocal, statusId, { timeout: 20_000 }).catch(() => null)
  await found?.dispose()
  await assertPageAccessible(page)
  if (!found) throw new ExtractError(`x_focal_tweet_not_found: ${statusId}`)
  const meta = await fetchXMeta(statusId, fetch, context.blockedOrigins)
  const article = await buildXArticle(page, { statusId, meta, pageUrl: page.url() })
  if (!meta && context.blockedOrigins?.has(new URL(META_ENDPOINT).origin)) {
    article.warnings?.push('x_meta_access_restricted')
  }
  return article
}

export const xAdapter: PlatformAdapter = { extractArticle }

export const x = definePlatform(xAdapter, {
  name: 'X/Twitter',
  article_patterns: [
    '(?:x|twitter)\\.com/[^/]+/status/\\d+',
    '(?:x|twitter)\\.com/[^/]+/article/\\d+',
  ],
})

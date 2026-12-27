import type { Page } from 'playwright-core'
import type { Config, PlatformConfig, Platforms } from './config/schema.ts'
import { BrowserManager } from './browser/manager.ts'
import { assertPageAccessible } from './browser/guards.ts'
import { SiteBlockedError } from './errors.ts'
import { adapterFor, detectPlatform, isArticlePage, isListPage } from './platforms/index.ts'
import { statusIdFromUrl } from './platforms/x.ts'
import { articleIdFromUrl } from './platforms/x-article.ts'
import { PLATFORMS } from './platforms/registry.ts'
import type { CrawlItem, CrawlOptions, CrawlResult, CrawlStatus, ExtractContext } from './types.ts'
import { downloadImages } from './output/images.ts'
import { buildExistingIndex, type ExistingIndex } from './output/dedupe.ts'
import { writeArticle } from './output/writer.ts'
import { isHttpUrl, normalizeUrl, redactTextUrls, redactUrl } from './url.ts'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function filterArticleLinks(links: string[], platformConfig: PlatformConfig): URL[] {
  return selectFreshLinks(links, new Map(), undefined, platformConfig).fresh.map(link => new URL(link))
}

async function openPage(
  browser: BrowserManager,
  page: Page,
  url: string,
  context: ExtractContext,
): Promise<void> {
  const origin = new URL(url).origin
  try {
    await browser.goto(page, url, context.platformConfig.wait_until)
  } catch (error) {
    if (error instanceof SiteBlockedError) {
      context.blockedOrigins?.add(origin)
      context.blockedOrigins?.add(error.origin)
    }
    throw error
  }
  await assertPageAccessible(page)
  assertTarget(url, page.url(), context)
}

/** Rejects a navigation that leaves the requested target, except X status/article id form changes. */
export function assertTarget(requested: string, actual: string, context: ExtractContext): void {
  const source = new URL(normalizeUrl(requested))
  const target = new URL(normalizeUrl(actual))
  if (source.protocol === 'http:' && target.protocol === 'https:') source.protocol = 'https:'
  if (context.platformId === 'x' && /^(x|twitter)\.com$/.test(target.hostname) &&
      target.protocol === 'https:') {
    const sourceStatus = statusIdFromUrl(source.href)
    if (sourceStatus && sourceStatus === statusIdFromUrl(target.href)) return
    const sourceArticle = articleIdFromUrl(source.href)
    if (sourceArticle && sourceArticle === articleIdFromUrl(target.href)) return
  }
  if (source.origin !== target.origin || source.pathname.replace(/\/$/, '') !== target.pathname.replace(/\/$/, '') ||
      source.search !== target.search || source.hash !== target.hash) throw new Error('navigation target changed')
}

function duplicate(url: string, path: string): CrawlItem {
  return { url: redactUrl(url), outcome: 'duplicate', path }
}

async function crawlArticle(
  browser: BrowserManager,
  url: string,
  context: ExtractContext,
  options: CrawlOptions,
  config: Config,
  existingIndex: ExistingIndex,
): Promise<CrawlItem> {
  const page = await browser.newPage()
  try {
    await openPage(browser, page, url, context)
    const stop = context.platformConfig.needs_scroll ? await browser.scroll(page) : undefined
    const article = await adapterFor(context.platformId).extractArticle(page, { ...context, requestedUrl: url })
    await assertPageAccessible(page)
    assertTarget(url, page.url(), context)
    if (context.platformId !== 'reddit') assertTarget(url, article.url, context)
    const key = normalizeUrl(article.url)
    const existing = existingIndex.get(key)
    if (existing) return duplicate(url, existing)
    const shouldDownload =
      !options.disableImages &&
      (options.downloadImages === true || config.download_images)
    const downloads = shouldDownload
      ? await downloadImages(article.images, options.outputDir, article.url, config, context.blockedOrigins)
      : undefined
    const warnings = [...(article.warnings ?? []), ...(downloads?.warnings ?? [])]
    if (stop === 'timeout' || stop === 'step_cap') warnings.push(`scroll_${stop}`)
    const written = await writeArticle({ ...article, warnings }, context, options.outputDir, downloads?.imageMap, existingIndex)
    return written
      ? { url: redactUrl(url), outcome: 'saved', ...written }
      : duplicate(url, existingIndex.get(key)!)
  } finally {
    await page.close().catch(() => console.warn('article page cleanup failed'))
  }
}

export function selectFreshLinks(
  links: string[],
  existing: ExistingIndex,
  limit?: number,
  platform?: PlatformConfig,
  seen = { raw: new Set<string>(), keys: new Set<string>() },
): { fresh: string[]; skipped: string[] } {
  const fresh: string[] = []
  const skipped: string[] = []
  for (const link of links) {
    if (seen.raw.has(link)) continue
    seen.raw.add(link)
    if (!isHttpUrl(link)) continue
    if (platform) {
      const url = new URL(link)
      if (isListPage(url, platform) || !isArticlePage(url, platform)) continue
    }
    const key = normalizeUrl(link)
    if (seen.keys.has(key)) continue
    seen.keys.add(key)
    if (existing.has(key)) {
      skipped.push(link)
      continue
    }
    fresh.push(link)
    if (limit !== undefined && fresh.length >= limit) break
  }
  return { fresh, skipped }
}

async function collectList(
  browser: BrowserManager,
  url: string,
  context: ExtractContext,
  existing: ExistingIndex,
  limit: number | undefined,
  extract: (page: Page, context: ExtractContext) => Promise<string[]>,
) {
  const page = await browser.newPage()
  try {
    await openPage(browser, page, url, context)
    // Virtual lists may remove earlier rows while the viewport moves.
    const seen = { raw: new Set<string>(), keys: new Set<string>() }
    const fresh: string[] = []
    const skipped: string[] = []
    async function collect() {
      const links = await extract(page, context)
      await assertPageAccessible(page)
      assertTarget(url, page.url(), context)
      const remaining = limit === undefined ? undefined : limit - fresh.length
      const batch = selectFreshLinks(links, existing, remaining, context.platformConfig, seen)
      fresh.push(...batch.fresh)
      skipped.push(...batch.skipped)
      return limit !== undefined && fresh.length >= limit
    }
    const stop = context.platformConfig.needs_scroll ? await browser.scroll(page, collect) : undefined
    if (!stop) await collect()
    if (!seen.keys.size) throw new Error('no article links found on list page')
    return { fresh, skipped, stop }
  } finally {
    await page.close().catch(() => console.warn('list page cleanup failed'))
  }
}

export async function crawlUrls(
  urls: string[],
  config: Config,
  options: CrawlOptions,
  platforms: Platforms = PLATFORMS,
): Promise<CrawlResult> {
  const items: CrawlItem[] = []
  function fail(url: string, error: unknown) {
    const message = redactTextUrls(error instanceof Error ? error.message : String(error))
    items.push({ url: redactUrl(url), outcome: 'failed', error: message })
  }
  let articleCount = 0
  const blockedOrigins = new Set<string>()
  const browser = new BrowserManager(config)
  try {
    const existingIndex = await buildExistingIndex(options.outputDir)
    let startup: Promise<void> | undefined
    async function beforeNavigation(url: string) {
      if (blockedOrigins.has(new URL(url).origin)) throw new Error('site blocked earlier in this batch')
      if (!startup) {
        startup = browser.start()
        return startup
      }
      await startup
      await sleep(((options.delay ?? config.delay) + Math.random() * config.delay_jitter) * 1_000)
    }
    async function archive(url: string, context: ExtractContext) {
      const existing = existingIndex.get(normalizeUrl(url))
      if (existing) {
        items.push(duplicate(url, existing))
        return
      }
      try {
        await beforeNavigation(url)
        items.push(await crawlArticle(browser, url, context, options, config, existingIndex))
        articleCount++
      } catch (error) {
        fail(url, error)
      }
    }
    for (const [inputIndex, url] of urls.entries()) {
      const firstItem = items.length
      try {
        if (!isHttpUrl(url)) throw new Error('only http(s) URLs are supported')
        const parsed = new URL(url)
        const platformId = detectPlatform(parsed, platforms)
        const platformConfig = platforms[platformId]
        const context: ExtractContext = { config, platformConfig, platformId, blockedOrigins }
        const adapter = adapterFor(platformId)
        if (isListPage(parsed, platformConfig) && adapter.extractList) {
          await beforeNavigation(url)
          const max = options.limit ?? config.limit ?? undefined
          const selection = await collectList(browser, url, context, existingIndex, max, adapter.extractList)
          if (selection.stop === 'step_cap' || selection.stop === 'timeout') fail(url, `list scroll ${selection.stop}`)
          for (const link of selection.skipped) await archive(link, context)
          for (const link of selection.fresh) await archive(link, context)
        } else {
          await archive(url, context)
        }
      } catch (error) {
        fail(url, error)
      }
      if (urls.length > 1) {
        for (let i = firstItem; i < items.length; i++) items[i].inputIndex = inputIndex
      }
    }
  } finally {
    await browser.close()
  }
  const files = items.filter(item => item.outcome === 'saved').map(item => item.path)
  const skipped = items.filter(item => item.outcome === 'duplicate').map(item => item.url)
  const errors = items.filter(item => item.outcome === 'failed').map(item => `${item.url}: ${item.error}`)
  let status: CrawlStatus = 'failed'
  if (files.length) status = errors.length ? 'partial' : 'ok'
  else if (!errors.length && skipped.length) status = 'duplicate'
  return { status, files, skipped, errors, articleCount, items }
}

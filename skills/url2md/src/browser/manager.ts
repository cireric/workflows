import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { chromium, type Browser, type BrowserContext, type Page, type Response } from 'playwright-core'
import type { Config } from '../config/schema.ts'
import { isAccessRestricted, NavigationError, SiteBlockedError } from '../errors.ts'
import { isHttpUrl, redactTextUrls, redactUrl } from '../url.ts'
import type { WaitUntil } from '../config/schema.ts'

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

export function findChromePath(): string | undefined {
  let candidates: string[]
  if (process.platform === 'darwin') {
    candidates = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      `${homedir()}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
    ]
  } else if (process.platform === 'win32') {
    candidates = ['ProgramFiles', 'ProgramFiles(x86)', 'LocalAppData']
      .filter(key => process.env[key])
      .map(key => `${process.env[key]}\\Google\\Chrome\\Application\\chrome.exe`)
  } else {
    candidates = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium']
  }
  return candidates.find((candidate) => candidate && existsSync(candidate))
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class BrowserManager {
  private browser?: Browser
  private context?: BrowserContext
  private readonly config: Config

  constructor(config: Config) {
    this.config = config
  }

  async start(): Promise<void> {
    this.browser = await chromium.launch({
      headless: this.config.headless,
      chromiumSandbox: true,
      channel: this.config.browser_channel || undefined,
      args: ['--disable-blink-features=AutomationControlled', '--disable-dev-shm-usage'],
    })
    this.context = await this.browser.newContext({
      userAgent: this.config.user_agent ?? DEFAULT_USER_AGENT,
      viewport: { width: this.config.viewport_width, height: this.config.viewport_height },
      locale: this.config.locale,
      timezoneId: this.config.timezone,
    })
    if (this.config.cookies_file) {
      const path = this.config.cookies_file.replace(/^~(?=\/)/, homedir())
      const text = await readFile(path, 'utf8')
      try {
        const raw: unknown = JSON.parse(text)
        const cookies = raw && typeof raw === 'object' && 'cookies' in raw ? raw.cookies : raw
        if (!Array.isArray(cookies)) throw new TypeError()
        if (cookies.length) await this.context.addCookies(cookies)
      } catch {
        // JSON and browser validation errors may quote credentials.
        throw new Error('Invalid cookies_file: expected a JSON cookie array or storage state')
      }
    }
  }

  async newPage(): Promise<Page> {
    if (!this.context) throw new Error('browser context is not started')
    const page = await this.context.newPage()
    page.setDefaultTimeout(30_000)
    return page
  }

  async goto(page: Page, url: string, waitUntil: WaitUntil): Promise<Response | null> {
    if (!isHttpUrl(url)) throw new NavigationError(`unsupported URL scheme: ${redactUrl(url)}`)
    // Chrome may reject goto for an empty HTTP error body after emitting the response.
    let httpError: Response | undefined
    const capture = (res: Response) => {
      if (res.status() >= 400 && res.request().isNavigationRequest() && res.frame() === page.mainFrame()) {
        httpError = res
      }
    }
    page.on('response', capture)
    let response: Response | null
    try {
      response = await page.goto(url, { waitUntil, timeout: 45_000 })
    } catch (error) {
      if (!httpError) {
        const message = error instanceof Error ? error.message : String(error)
        throw new NavigationError(`navigation failed for ${redactUrl(url)}: ${redactTextUrls(message)}`)
      }
      response = httpError
    } finally {
      page.off('response', capture)
    }
    if (response && !response.ok()) {
      if (isAccessRestricted(response.status())) {
        throw new SiteBlockedError(response.status(), new URL(response.url()).origin)
      }
      throw new NavigationError(`HTTP ${response.status()} for ${redactUrl(url)}`)
    }
    return response
  }

  async scroll(page: Page, enough?: () => Promise<boolean>): Promise<'bottom' | 'limit' | 'timeout' | 'step_cap'> {
    const deadline = Date.now() + 45_000
    const wait = (seconds: number) => sleep(Math.min(seconds * 1_000, Math.max(0, deadline - Date.now())))
    let stable = 0
    let previousHeight = 0
    for (let step = 0; step < 100 && Date.now() < deadline; step++) {
      if (await enough?.()) return 'limit'
      const { height, bottom } = await page.evaluate(() => {
        const height = document.documentElement.scrollHeight
        const bottom = window.scrollY + window.innerHeight >= height - 1
        if (!bottom) window.scrollBy({ top: window.innerHeight, behavior: 'instant' })
        return { height, bottom }
      })
      stable = bottom && height === previousHeight ? stable + 1 : 0
      previousHeight = height
      if (stable >= this.config.max_scroll_no_change) break
      await wait(this.config.scroll_step_delay)
    }
    await wait(this.config.scroll_settle_delay)
    if (await enough?.()) return 'limit'
    const settled = stable >= this.config.max_scroll_no_change &&
      await page.evaluate(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1)
    if (!enough) await page.evaluate(() => window.scrollTo(0, 0))
    if (settled) return 'bottom'
    return Date.now() >= deadline ? 'timeout' : 'step_cap'
  }

  async close(): Promise<void> {
    await this.context?.close().catch(() => console.warn('browser context cleanup failed'))
    await this.browser?.close().catch(() => console.warn('browser cleanup failed'))
    this.context = undefined
    this.browser = undefined
  }
}

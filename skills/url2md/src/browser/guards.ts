import type { Page } from 'playwright-core'
import { NavigationError } from '../errors.ts'

const LOGIN_URL_PATTERNS = [
  /\/i\/flow\/login/i,
  /\/login(?:[/?#]|$)/i,
  /\/signin(?:[/?#]|$)/i,
  /\/auth(?:[/?#]|$)/i,
]

const BLOCK_TITLE_RE =
  /^(环境异常|验证码|人机验证|安全验证|captcha|security check|verify you are human|just a moment|checking your browser|access denied)(?:\s*[.\-—|·:：]\s*.*)?$/i

const WALL = /^(?:当前环境异常|环境异常|请完成(?:安全|人机)验证|请先登录|(?:请(?:先)?)?(?:登录|付费|订阅)后(?:继续|查看|阅读|继续阅读|查看全文|阅读全文|阅读完整内容)|please verify you are human|please (?:sign in|log in) to continue|subscribe to continue reading)[。.!！,，\s]*$/i

export function detectAccessBlock(url: string, title: string, body = ''): string | undefined {
  const normalizedTitle = title.trim().toLowerCase()
  const titleHit = BLOCK_TITLE_RE.exec(normalizedTitle)?.[1]
  if (titleHit) return titleHit
  const urlHit = LOGIN_URL_PATTERNS.find((pattern) => pattern.test(new URL(url).pathname))
  if (urlHit) return `login URL (${urlHit.source})`
  const lines = body.trim().split(/\n+/)
  if (lines.slice(-2).some(line => WALL.test(line.trim()))) return 'access wall'
  return undefined
}

export async function assertPageAccessible(page: Page): Promise<void> {
  const { title, samples } = await page.evaluate(() => {
    const samples: string[] = []
    for (const node of [document.body, ...document.querySelectorAll<HTMLElement>(
      'main,article,[role="dialog"],.paywall,[data-paywall],.login-wall',
    )]) {
      if (!node || node.closest('aside,nav,[hidden]') || !node.getClientRects().length) continue
      const text = node.innerText.trimEnd().slice(-512)
      if (!text) continue
      const last = text.split('\n').at(-1)?.trim()
      if (last && Array.from(node.querySelectorAll('pre,code,blockquote')).some(example =>
        example.textContent?.trim().endsWith(last))) continue
      samples.push(text)
    }
    return { title: document.title, samples }
  })
  const block = detectAccessBlock(page.url(), title) || samples.some(body =>
    detectAccessBlock(page.url(), '', body)) && 'access wall'
  if (block) throw new NavigationError(`access blocked: ${block}`)
}

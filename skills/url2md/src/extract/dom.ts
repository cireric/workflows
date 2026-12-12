import type { Page } from 'playwright-core'
import { createDocument } from '@mixmark-io/domino'
import { isHttpUrl } from '../url.ts'

export function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

export function absoluteUrl(value: string | null | undefined, base: string): string {
  const raw = (value ?? '').trim()
  if (!raw || raw.startsWith('#')) return raw
  return URL.canParse(raw, base) ? new URL(raw, base).toString() : raw
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export async function waitForSelector(page: Page, selector: string, timeout = 20_000): Promise<void> {
  if (selector) await page.waitForSelector(selector, { timeout, state: 'attached' })
}

export function pickSrcset(value: string | null | undefined): string {
  let best = ''
  let weight = -1
  for (const part of (value ?? '').split(',')) {
    const match = /^(\S+)(?:\s+(\d+(?:\.\d+)?)([wx]))?$/.exec(part.trim())
    if (!match) continue
    const score = Number(match[2] ?? 1) * (match[3] === 'w' ? 1 : 1_000)
    if (score > weight) {
      best = match[1]
      weight = score
    }
  }
  return best
}

export function imageSource(img: Element): string {
  const source = img.closest('picture')?.querySelector('source[srcset], source[data-srcset]')
  return img.getAttribute('data-src') || img.getAttribute('data-original') ||
    img.getAttribute('data-lazy-src') || img.getAttribute('data-actualsrc') ||
    pickSrcset(img.getAttribute('srcset') || img.getAttribute('data-srcset')) ||
    pickSrcset(source?.getAttribute('srcset') || source?.getAttribute('data-srcset')) ||
    img.getAttribute('src') || ''
}

export function articleImages(html: string, baseUrl: string): string[] {
  if (!/<img\b/i.test(html)) return []
  const root = createDocument(`<body>${html}`).body
  const urls = Array.from(root.querySelectorAll('img'), img => absoluteUrl(imageSource(img), baseUrl))
  return [...new Set(urls.filter(isHttpUrl))]
}

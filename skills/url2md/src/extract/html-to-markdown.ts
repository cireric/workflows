import { createDocument } from '@mixmark-io/domino'
import TurndownService from 'turndown'
import { gfm } from '@joplin/turndown-plugin-gfm'
import type { PlatformConfig } from '../config/schema.ts'
import { absoluteUrl, imageSource } from './dom.ts'
import { cleanContentText, cleanContentUrl, CONTENT_URL, isHttpUrl } from '../url.ts'

export interface MarkdownOptions {
  baseUrl: string
  platform: PlatformConfig
  imageMap?: Record<string, string>
  tailScanLines?: number
}

export interface MarkdownResult {
  markdown: string
  truncatedTail?: string
  redacted?: boolean
}

// A URL can span multiple inline elements (including syntax highlighting).
function cleanTextRuns(root: HTMLElement): boolean {
  let redacted = false
  let run: Text[] = []
  function flush() {
    const text = run.map(node => node.data).join('')
    const matches = [...text.matchAll(CONTENT_URL)]
    for (const match of matches.reverse()) {
      const safe = cleanContentText(match[0])
      if (safe === match[0]) continue
      redacted = true
      const end = match.index + match[0].length
      let pos = 0
      for (const node of run) {
        const next = pos + node.length
        if (next > match.index && pos < end) {
          const prefix = pos <= match.index ? node.data.slice(0, match.index - pos) + safe : ''
          node.data = prefix + node.data.slice(end - pos)
        }
        pos = next
        if (pos >= end) break
      }
    }
    run = []
  }
  function visit(node: Node) {
    if (node.nodeType === 3) {
      run.push(node as Text)
      return
    }
    const boundary = /^(P|DIV|LI|BR|PRE|TD|TH|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE|IMG)$/.test(node.nodeName)
    if (boundary && run.length) flush()
    for (const child of Array.from(node.childNodes)) visit(child)
    if (boundary && run.length) flush()
  }
  visit(root)
  flush()
  return redacted
}

function prepareHtml(html: string, options: MarkdownOptions) {
  let content = html
  for (const pattern of options.platform.noise_html_patterns) content = content.replace(new RegExp(pattern, 'gis'), '')
  const root = createDocument(`<body>${content.replace(/<!--[\s\S]*?-->/g, '')}`).body
  const nodes = (selector: string) => Array.from(root.querySelectorAll(selector))
  for (const node of nodes('script,style,noscript,svg,iframe,form,object,embed,template,link,meta,base')) node.remove()
  let redacted = cleanTextRuns(root)
  for (const img of nodes('img')) img.setAttribute('src', imageSource(img))
  for (const source of nodes('source')) source.remove()
  // The GFM plugin can serialize a complete table as HTML, ignoring child replacements.
  for (const node of nodes('*')) {
    const image = node.nodeName === 'IMG'
    const attr = image ? 'src' : 'href'
    const raw = image || node.nodeName === 'A' ? node.getAttribute(attr) : null
    for (const { name, value } of Array.from(node.attributes)) {
      if (name === 'alt' || name === 'title') {
        const cleaned = cleanContentText(value)
        if (cleaned !== value) redacted = true
        node.setAttribute(name, cleaned)
      } else if (name === 'class' && !node.closest('table') && /^(DIV|CODE|PRE)$/.test(node.nodeName)) {
        const language = /\b(?:language-|highlight-(?:source|text)-)([\w+.-]+)/.exec(value)?.[1]
        if (language) node.setAttribute('class', `language-${language}`)
        else node.removeAttribute(name)
      } else if (!(['colspan', 'rowspan', 'start'].includes(name) && /^\d{1,4}$/.test(value)) &&
        !(name === 'align' && /^(left|right|center)$/i.test(value)) &&
        !(['role', 'type'].includes(name) && value === 'checkbox') &&
        !(['checked', 'aria-checked'].includes(name) && /^(true|false|checked)?$/.test(value))) {
        node.removeAttribute(name)
      }
    }
    if (!raw) continue
    const source = absoluteUrl(raw, options.baseUrl)
    const local = image ? options.imageMap?.[source] : undefined
    const safe = cleanContentUrl(source)
    if (!local && (safe !== source || !(isHttpUrl(source) || (!image && /^(#|mailto:|tel:)/i.test(source))))) {
      redacted = true
      if (image) {
        node.parentNode?.replaceChild(root.ownerDocument.createTextNode('[image omitted: sensitive URL]'), node)
        continue
      }
      if (!isHttpUrl(safe)) continue
      if (node.textContent?.trim() === raw) node.textContent = safe
    }
    node.setAttribute(attr, local ?? safe)
  }
  return { root, redacted }
}

function truncateTail(root: HTMLElement, options: MarkdownOptions): string | undefined {
  const markers = options.platform.tail_noise_markers
  if (!markers.length) return
  let remaining = options.tailScanLines ?? 30
  let first: Element | undefined
  let marker: string | undefined
  for (const node of Array.from(root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,div,pre,table,blockquote,ul,ol')).reverse()) {
    if (node.parentElement?.closest('pre,table,blockquote,ul,ol')) continue
    if (node.nodeName === 'DIV' && node.querySelector('p,div,h1,h2,h3,h4,h5,h6,pre,table,blockquote,ul,ol')) continue
    if (remaining <= 0) break
    const text = (node.textContent ?? '').trim()
    remaining -= text.split('\n').length + node.querySelectorAll('br').length
    if (/^(PRE|TABLE|BLOCKQUOTE|UL|OL)$/.test(node.nodeName) || node.querySelector('code,img')) continue
    const clean = text.replace(/[：:，,。.!！?？、\-—|]+$/, '').trim()
    if (markers.includes(clean)) {
      marker = clean
      first = node
    }
  }
  if (!first) return
  let node: Node | null = first
  while (node && node !== root) {
    const parent: ParentNode | null = node.parentNode
    while (node.nextSibling) parent?.removeChild(node.nextSibling)
    if (node === first) parent?.removeChild(node)
    node = parent
  }
  return marker
}

export function htmlToMarkdown(html: string, options: MarkdownOptions): MarkdownResult {
  const { root, redacted } = prepareHtml(html, options)
  const truncatedTail = truncateTail(root, options)
  const service = new TurndownService({
    headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', strongDelimiter: '**',
  })
  service.use(gfm)
  // GFM collapses runs of pipes in cells and cannot express multiline code reliably.
  service.addRule('complexTable', {
    filter: node => node.nodeName === 'TABLE' && Boolean(node.querySelector('pre,table,[rowspan],[colspan]') ||
      node.textContent?.includes('||')),
    replacement: (_, node) => `\n\n${node.outerHTML}\n\n`,
  })
  service.addRule('preservePre', {
    filter: 'pre',
    replacement: (_, node) => {
      const copy = node.cloneNode(true) as HTMLElement
      for (const br of Array.from(copy.querySelectorAll('br'))) {
        br.parentNode?.replaceChild(br.ownerDocument.createTextNode('\n'), br)
      }
      for (const line of Array.from(copy.querySelectorAll('div'))) {
        if (line.nextSibling && !line.nextSibling.textContent?.startsWith('\n')) line.appendChild(copy.ownerDocument.createTextNode('\n'))
      }
      const code = copy.textContent ?? ''
      const language = /\blanguage-([\w+.-]+)/.exec(node.firstElementChild?.className || node.className || node.parentElement?.className || '')?.[1] ?? ''
      let size = 3
      for (const match of code.matchAll(/`{3,}/g)) size = Math.max(size, match[0].length + 1)
      const fence = '`'.repeat(size)
      return `\n\n${fence}${language}\n${code.replace(/\n$/, '')}\n${fence}\n\n`
    },
  })
  return { markdown: service.turndown(root).trim(), truncatedTail, redacted }
}

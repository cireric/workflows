import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Article, ExtractContext, Fidelity } from '../types.ts'
import { htmlToMarkdown } from '../extract/html-to-markdown.ts'
import { fileName, normalizeDate } from './filename.ts'
import { findExisting, type ExistingIndex } from './dedupe.ts'
import { localIso, renderDocument } from './frontmatter.ts'
import { cleanContentText, cleanUrl, normalizeUrl, redactUrl } from '../url.ts'

export interface WriteResult {
  path: string
  fidelity: Fidelity
  warnings: string[]
}

function stripLeadingTitle(body: string, title: string): string {
  const lines = body.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    if (!(lines[index] ?? '').trim()) continue
    if ((lines[index] ?? '').startsWith('# ') && (lines[index] ?? '').slice(2).trim() === title.trim()) {
      lines.splice(index, 1)
    }
    break
  }
  return lines.join('\n').trim()
}

function cleanAuthor(author: string): string {
  let result = author.trim()
  for (let index = 0; index < 2; index += 1) {
    result = result.replace(/^(作者|Author)[：:]\s*/i, '').trim()
  }
  return result
}

function dropBylineLines(body: string, author: string, published: string): string {
  const lines = body.split('\n')
  const firstContent = lines.findIndex(raw => {
    const line = raw.trim()
    if (!line) return false
    if (author && /^(作者|Author)[：:]\s*/i.test(line) && cleanAuthor(line) === author) return false
    if (published && /^(?:日期|发布时间)[：:]\s*(.+)$/.exec(line)?.[1] === published) return false
    return true
  })
  return firstContent < 0 ? '' : lines.slice(firstContent).join('\n')
}

export async function writeArticle(
  article: Article,
  context: ExtractContext,
  outputDir: string,
  imageMap?: Record<string, string>,
  existingIndex?: ExistingIndex,
): Promise<WriteResult | undefined> {
  const sourceUrl = cleanUrl(article.url)
  const dedupeKey = normalizeUrl(article.url)
  const existing = existingIndex?.get(dedupeKey) ?? (existingIndex ? undefined : await findExisting(outputDir, article.url))
  if (existing) return undefined
  const markdown = htmlToMarkdown(article.contentHtml, {
    baseUrl: article.url,
    platform: context.platformConfig,
    imageMap,
    tailScanLines: context.config.tail_scan_lines,
  })
  const title = cleanContentText(article.title)
  const byline = cleanContentText(article.author)
  const author = cleanAuthor(byline)
  const published = normalizeDate(article.date)
  let body = stripLeadingTitle(markdown.markdown, title)
  body = dropBylineLines(body, author, published)
  if (!body) throw new Error(`empty body: ${redactUrl(article.url)}`)
  const warnings = new Set(article.warnings ?? [])
  if (!author) warnings.add('missing_author')
  if (!published) warnings.add('missing_date')
  if (markdown.truncatedTail) warnings.add('tail_noise_trimmed')
  if (markdown.redacted || title !== article.title || byline !== article.author) {
    warnings.add('sensitive_url_redacted')
  }
  if (/!\[[^\]]*\]\(https?:/.test(body)) warnings.add('images_remote')
  const partial = [...warnings].some(warning => warning !== 'images_remote')
  const fidelity = article.fidelity === 'partial' || partial ? 'partial' : 'full'
  const document = renderDocument(
    {
      title,
      sourceUrl,
      platform: context.platformId,
      author,
      published,
      savedAt: localIso(),
      fidelity,
      status: fidelity === 'full' ? 'complete' : 'partial',
      warnings: [...warnings],
    },
    body,
  )
  await mkdir(outputDir, { recursive: true })
  const path = join(outputDir, fileName(title, sourceUrl))
  try {
    await writeFile(path, document, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      const found = await findExisting(outputDir, article.url)
      if (found) {
        existingIndex?.set(dedupeKey, found)
        return undefined
      }
    }
    throw error
  }
  existingIndex?.set(dedupeKey, path)
  return { path, fidelity, warnings: [...warnings] }
}

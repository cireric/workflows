import { createHash } from 'node:crypto'

export function slugify(title: string): string {
  let value = title
    .replace(/[：:；;，,。.、！!？?（）()【】\[\]《》<>“”"'‘’]+/g, ' ')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/[^\w\u4e00-\u9fff\s-]+/gu, ' ')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
  if (value.length > 60) value = value.slice(0, 60).replace(/[-.]+$/g, '')
  return value || 'untitled'
}

export function datePart(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function fileName(title: string, sourceUrl: string, date = new Date()): string {
  const digest = createHash('sha256').update(sourceUrl).digest('hex').slice(0, 12)
  return `${datePart(date)}-${slugify(title)}-${digest}.md`
}

export function normalizeDate(value: string): string {
  const match = /(\d{4})[年/\-.](\d{1,2})[月/\-.](\d{1,2})/.exec(value)
  if (!match) return ''
  const month = String(Number(match[2])).padStart(2, '0')
  const day = String(Number(match[3])).padStart(2, '0')
  return `${match[1]}-${month}-${day}`
}

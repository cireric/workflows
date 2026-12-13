import type { PlatformId } from '../config/schema.ts'
import type { Fidelity } from '../types.ts'

export interface FrontmatterInput {
  title: string
  sourceUrl: string
  platform: PlatformId
  author: string
  published: string
  savedAt: string
  fidelity: Fidelity
  status: 'complete' | 'partial'
  warnings: string[]
}

function yamlString(value: string): string {
  return JSON.stringify(value)
}

export function renderDocument(input: FrontmatterInput, body: string): string {
  const lines = [
    '---',
    `title: ${yamlString(input.title)}`,
    `source_url: ${yamlString(input.sourceUrl)}`,
    `platform: ${yamlString(input.platform)}`,
    `author: ${yamlString(input.author)}`,
    `published: ${yamlString(input.published)}`,
    `saved_at: ${yamlString(input.savedAt)}`,
    'extractor: "url2md"',
    `fidelity: ${yamlString(input.fidelity)}`,
    `status: ${yamlString(input.status)}`,
    `warnings: [${input.warnings.map(yamlString).join(', ')}]`,
    '---',
    '',
    `# ${input.title}`,
    '',
    body.trim(),
    '',
  ]
  return lines.join('\n')
}

export function localIso(date = new Date()): string {
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const hours = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, '0')
  const minutes = String(Math.abs(offsetMinutes) % 60).padStart(2, '0')
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 19)
  return `${local}${sign}${hours}:${minutes}`
}

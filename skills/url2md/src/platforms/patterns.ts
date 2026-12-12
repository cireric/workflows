import type { PlatformConfig, PlatformId } from '../config/schema.ts'

export function compilePattern(pattern: string): RegExp {
  return new RegExp(pattern.startsWith('^') ? pattern : `^(?:${pattern})`)
}

export function canonicalUrl(url: URL): string {
  return `${url.host.toLowerCase().replace(/^(?:www|old|new)\./, '')}${url.pathname}${url.search}`
}

export function matchesAny(url: URL, patterns: string[]): boolean {
  const target = canonicalUrl(url)
  return patterns.some((pattern) => {
    try {
      return compilePattern(pattern).test(target)
    } catch {
      return false
    }
  })
}

export function validatePlatformPatterns(
  platforms: Record<PlatformId, PlatformConfig>,
): string[] {
  const errors: string[] = []
  for (const [id, config] of Object.entries(platforms)) {
    for (const field of ['article_patterns', 'list_patterns', 'noise_html_patterns'] as const) {
      for (const [index, pattern] of config[field].entries()) {
        try {
          compilePattern(pattern)
        } catch (error) {
          errors.push(`${id}.${field}[${index}] invalid regex: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
  }
  return errors
}

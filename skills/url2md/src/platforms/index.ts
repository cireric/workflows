import type { PlatformAdapter } from '../types.ts'
import { PLATFORM_IDS, type PlatformConfig, type PlatformId, type Platforms } from '../config/schema.ts'
import { PLATFORMS, registry } from './registry.ts'
import { matchesAny } from './patterns.ts'

export function detectPlatform(url: URL, platforms: Platforms = PLATFORMS): PlatformId {
  for (const id of PLATFORM_IDS) {
    if (id === 'generic') continue
    const config = platforms[id]
    if (matchesAny(url, [...config.article_patterns, ...config.list_patterns])) {
      return id
    }
  }
  return 'generic'
}

export function isArticlePage(url: URL, config: PlatformConfig): boolean {
  return matchesAny(url, config.article_patterns)
}

export function isListPage(url: URL, config: PlatformConfig): boolean {
  return matchesAny(url, config.list_patterns)
}

export function adapterFor(platformId: PlatformId): PlatformAdapter {
  return registry[platformId].adapter
}

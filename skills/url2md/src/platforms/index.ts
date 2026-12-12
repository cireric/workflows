import type { PlatformAdapter } from '../types.ts'
import { PLATFORM_IDS, type PlatformConfig, type PlatformId, type Platforms } from '../config/schema.ts'
import { PLATFORMS } from './registry.ts'
import { configAdapter } from './generic.ts'
import { matchesAny } from './patterns.ts'
import { redditAdapter } from './reddit.ts'
import { xAdapter } from './x.ts'
import { zhihuAdapter } from './zhihu.ts'

const adapters: Record<PlatformId, PlatformAdapter> = {
  wechat: configAdapter,
  zhihu: zhihuAdapter,
  jianshu: configAdapter,
  bilibili: configAdapter,
  sspai: configAdapter,
  reddit: redditAdapter,
  x: xAdapter,
  generic: configAdapter,
}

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
  return adapters[platformId]
}

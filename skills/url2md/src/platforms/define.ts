import type { PlatformConfig } from '../config/schema.ts'
import type { PlatformAdapter } from '../types.ts'

export function definePlatform(adapter: PlatformAdapter, config: Pick<PlatformConfig, 'name'> & Partial<PlatformConfig>) {
  const defaults: Omit<PlatformConfig, 'name'> = {
    article_patterns: [],
    list_patterns: [],
    article_selector: '',
    title_selector: '',
    author_selector: '',
    date_selector: '',
    list_link_selector: 'a',
    needs_scroll: false,
    wait_selector: '',
    tail_noise_markers: [],
    noise_html_patterns: [],
    wait_until: 'domcontentloaded',
  }
  return { adapter, config: { ...defaults, ...config } }
}

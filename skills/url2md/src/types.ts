import type { Page } from 'playwright-core'
import type { Config, PlatformConfig, PlatformId } from './config/schema.ts'

export type Fidelity = 'full' | 'partial'

export interface Article {
  title: string
  author: string
  date: string
  url: string
  contentHtml: string
  images: string[]
  warnings?: string[]
  fidelity?: Fidelity
}

export interface ExtractContext {
  config: Config
  platformConfig: PlatformConfig
  platformId: PlatformId
  requestedUrl?: string
  blockedOrigins?: Set<string>
}

export interface PlatformAdapter {
  extractArticle(page: Page, context: ExtractContext): Promise<Article>
  extractList?(page: Page, context: ExtractContext): Promise<string[]>
}

export interface CrawlOptions {
  outputDir: string
  limit?: number
  downloadImages?: boolean
  disableImages?: boolean
  delay?: number
}

export type CrawlStatus = 'ok' | 'partial' | 'duplicate' | 'failed'

/** Zero-based inputIndex links redacted results to the original multi-URL request. */
export type CrawlItem = { inputIndex?: number } & (
  | { url: string; outcome: 'saved'; path: string; fidelity: Fidelity; warnings: string[] }
  | { url: string; outcome: 'duplicate'; path: string }
  | { url: string; outcome: 'failed'; error: string }
)

export interface CrawlResult {
  status: CrawlStatus
  items: CrawlItem[]
  files: string[]
  skipped: string[]
  errors: string[]
  /** Successful extractions, including duplicates identified only after navigation. */
  articleCount: number
}

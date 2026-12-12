import { z } from 'zod'

export const PLATFORM_IDS = [
  'wechat',
  'zhihu',
  'jianshu',
  'bilibili',
  'sspai',
  'reddit',
  'x',
  'generic',
] as const

export type PlatformId = (typeof PLATFORM_IDS)[number]
export type WaitUntil = 'load' | 'domcontentloaded' | 'networkidle' | 'commit'

export const configSchema = z.object({
  output_dir: z.string().default('output'),
  download_images: z.boolean().default(false),
  images_dir: z.string().nullable().default(null),
  delay: z.number().nonnegative().default(2),
  delay_jitter: z.number().nonnegative().default(3),
  headless: z.boolean().default(true),
  user_agent: z.string().nullable().default(null),
  browser_channel: z.enum(['chrome', 'chromium']).default('chrome'),
  viewport_width: z.number().int().positive().default(1920),
  viewport_height: z.number().int().positive().default(1080),
  locale: z.string().default('zh-CN'),
  timezone: z.string().default('Asia/Shanghai'),
  cookies_file: z.string().nullable().default(null),
  limit: z.number().int().positive().nullable().default(null),
  scroll_step_delay: z.number().nonnegative().default(0.3),
  scroll_settle_delay: z.number().nonnegative().default(0.5),
  max_scroll_no_change: z.number().int().positive().default(3),
  tail_scan_lines: z.number().int().positive().default(30),
  image_download_timeout: z.number().positive().default(30),
})

export interface PlatformConfig {
  name: string
  article_patterns: string[]
  list_patterns: string[]
  article_selector: string
  title_selector: string
  author_selector: string
  date_selector: string
  list_link_selector: string
  needs_scroll: boolean
  wait_selector: string
  tail_noise_markers: string[]
  noise_html_patterns: string[]
  wait_until: WaitUntil
}

export type Config = z.infer<typeof configSchema>
export type Platforms = Record<PlatformId, PlatformConfig>

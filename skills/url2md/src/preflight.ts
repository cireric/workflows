import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import type { Config } from './config/schema.ts'
import { validatePlatformPatterns } from './platforms/patterns.ts'
import { PLATFORMS } from './platforms/registry.ts'
import { findChromePath } from './browser/manager.ts'

export function preflight(config: Config): string[] {
  const errors: string[] = []
  const [majorText, minorText] = process.versions.node.split('.')
  const major = Number(majorText)
  const minor = Number(minorText)
  if (major < 23 || (major === 23 && minor < 6)) {
    errors.push(`Node >= 23.6 is required; current ${process.versions.node}`)
  }
  if (!PLATFORMS.generic) errors.push('platform registry is missing the generic platform')
  errors.push(...validatePlatformPatterns(PLATFORMS))
  if (config.browser_channel === 'chrome') {
    if (!findChromePath()) {
      errors.push('Google Chrome not found. Install Chrome, or set browser_channel to chromium and run `npx playwright install chromium`.')
    }
  } else if (config.browser_channel === 'chromium') {
    const executable = chromium.executablePath()
    if (!executable || !existsSync(executable)) {
      errors.push('Playwright Chromium is not installed. Run `npx playwright install chromium`.')
    }
  }
  return errors
}

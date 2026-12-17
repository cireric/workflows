import { chromium } from 'playwright-core'
import { configSchema, type Config } from '../src/config/schema.ts'

/** Deterministic defaults so tests never read the user's config.yaml. */
export function testConfig(overrides: Partial<Config> = {}): Config {
  return { ...configSchema.parse({}), ...overrides }
}

export async function offlineBrowser() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true })
  return {
    newPage: () => browser.newPage({ offline: true, serviceWorkers: 'block' }),
    close: () => browser.close(),
  }
}

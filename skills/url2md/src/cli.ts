import { parseArgs } from 'node:util'
import { dirname, isAbsolute, resolve } from 'node:path'
import { loadConfig, ConfigError } from './config/load.ts'
import { preflight } from './preflight.ts'
import { crawlUrls } from './app.ts'
import { DEFAULT_CONFIG_PATH, expandHome } from './paths.ts'
import { redactTextUrls } from './url.ts'

interface CliValues {
  output?: string
  limit?: string
  'download-images'?: boolean
  'no-download-images'?: boolean
  delay?: string
  preflight?: boolean
  config?: string
  help?: boolean
}

function fail(reason: string, code = 2): number {
  const message = redactTextUrls(reason)
  console.error(message)
  console.log(JSON.stringify({ status: 'failed', files: [], skipped: [], errors: [message], articleCount: 0, items: [] }))
  return code
}

async function main(): Promise<number> {
  let values: CliValues
  let positionals: string[]
  try {
    const parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        output: { type: 'string' },
        limit: { type: 'string' },
        'download-images': { type: 'boolean', default: false },
        'no-download-images': { type: 'boolean', default: false },
        delay: { type: 'string' },
        preflight: { type: 'boolean', default: false },
        config: { type: 'string' },
        help: { type: 'boolean', default: false },
      },
    })
    values = parsed.values as CliValues
    positionals = parsed.positionals
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }

  if (values.help) {
    console.log(
      [
        'Usage: node src/cli.ts URL [URL...] [options]',
        '',
        '  --output DIR          output directory (default: config output_dir)',
        '  --limit N             max new candidates per list/question after deduplication',
        '  --download-images     download images locally',
        '  --no-download-images  disable image download even if config enables it',
        '  --delay SEC           base delay between requests',
        '  --preflight           check config, Node, and Chrome only',
        '  --config PATH         config.yaml path',
      ].join('\n'),
    )
    return 0
  }

  if (values['download-images'] && values['no-download-images']) {
    return fail('--download-images and --no-download-images are mutually exclusive')
  }

  let config
  const configPath = resolve(values.config ? expandHome(values.config) : DEFAULT_CONFIG_PATH)
  try {
    config = await loadConfig(configPath)
  } catch (error) {
    return fail(error instanceof ConfigError ? error.message : String(error))
  }

  const errors = preflight(config)
  if (values.preflight) {
    if (errors.length > 0) return fail(`PREFLIGHT FAIL\n${errors.map((e) => `  - ${e}`).join('\n')}`)
    console.log('PREFLIGHT OK')
    return 0
  }
  if (errors.length > 0) return fail(`PREFLIGHT FAIL\n${errors.map((e) => `  - ${e}`).join('\n')}`)
  if (positionals.length === 0) return fail('url is required')

  let limit: number | undefined
  if (values.limit !== undefined) {
    limit = Number(values.limit)
    if (!Number.isInteger(limit) || limit <= 0) return fail('--limit must be a positive integer')
  }
  let delay: number | undefined
  if (values.delay !== undefined) {
    delay = Number(values.delay)
    if (!Number.isFinite(delay) || delay < 0) return fail('--delay must be a non-negative number')
  }

  if (config.cookies_file && !isAbsolute(config.cookies_file) && !config.cookies_file.startsWith('~')) {
    config.cookies_file = resolve(dirname(configPath), config.cookies_file)
  }
  const outputDir = values.output
    ? resolve(expandHome(values.output))
    : isAbsolute(config.output_dir) || config.output_dir.startsWith('~')
      ? resolve(expandHome(config.output_dir))
      : resolve(dirname(configPath), config.output_dir)
  let result
  try {
    result = await crawlUrls(positionals, config, {
      outputDir,
      limit,
      downloadImages: values['download-images'],
      disableImages: values['no-download-images'],
      delay,
    })
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error), 1)
  }
  console.log(JSON.stringify(result, null, 2))
  return result.status === 'ok' || result.status === 'duplicate' ? 0 : 1
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    process.exitCode = fail(error instanceof Error ? error.message : String(error), 1)
  })

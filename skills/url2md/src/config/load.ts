import { readFile } from 'node:fs/promises'
import { parse } from 'yaml'
import { z } from 'zod'
import { DEFAULT_CONFIG_PATH } from '../paths.ts'
import { configSchema, type Config } from './schema.ts'

export class ConfigError extends Error {
  readonly path: string
  readonly issues: string[]

  constructor(path: string, issues: string[]) {
    super(`Invalid config in ${path}:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`)
    this.name = 'ConfigError'
    this.path = path
    this.issues = issues
  }
}

function zodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
}

export async function loadConfig(path: string = DEFAULT_CONFIG_PATH): Promise<Config> {
  let raw: unknown
  try {
    raw = parse(await readFile(path, 'utf8'))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT' && path === DEFAULT_CONFIG_PATH
    const hint = missing ? ' (copy config.sample.yaml to config.yaml)' : ''
    throw new ConfigError(path, [`${message}${hint}`])
  }
  const parsed = configSchema.safeParse(raw)
  if (!parsed.success) throw new ConfigError(path, zodIssues(parsed.error))
  return parsed.data
}

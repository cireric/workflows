import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_CONFIG_PATH = resolve(SKILL_ROOT, 'config.yaml')

export function expandHome(path: string): string {
  if (path === '~') return homedir()
  if (path.startsWith('~/')) return resolve(homedir(), path.slice(2))
  return path
}

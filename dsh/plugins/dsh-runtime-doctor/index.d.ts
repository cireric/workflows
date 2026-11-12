import type Schema from '@deepseek-ai/schemastery'

export interface Config {
  domains: Array<'plugin-check' | 'security' | 'session-health'>
  pluginCheckRoots: string[]
  allowedRoots: string[]
  allowedEndpoints: string[]
  includeSourceScan: boolean
  detail: 'summary' | 'standard' | 'full'
  strict: boolean
  sessionDeep: boolean
  maxFiles: number
  maxBytes: number
  maxFindings: number
  dshVersion: string
}

export declare const name: string
export declare const inject: readonly ['tools']
export declare const Config: Schema<Config>
export declare function apply(ctx: {
  tools: { register(definition: unknown): () => void }
  get?(name: string): unknown
}, config?: Partial<Config>): void

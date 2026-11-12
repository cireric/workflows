/**
 * dsh-runtime-doctor — one bundle, three read-only model tools.
 * @module @omdsh-dev/dsh-runtime-doctor
 */
import path from 'node:path'
import Schema from '@deepseek-ai/schemastery'
import { resolveDshHome } from './src/core/fs-safe.js'
import { runPluginCheck } from './src/tools/plugin-check.js'
import { runSecurityAudit } from './src/tools/security-audit.js'
import { runSessionHealth } from './src/tools/session-health.js'

export const name = 'runtime-doctor'
export const inject = ['tools']

export const PLUGIN_CHECK_ACTIONS = ['check', 'scan', 'schema']
export const SECURITY_ACTIONS = ['scan_config', 'scan_plugins', 'scan_sessions', 'scan_network', 'scan_logs', 'scan_skills', 'scan_mcp', 'report', 'rules']
export const SESSION_ACTIONS = ['scan', 'file', 'stats']
const DOMAINS = ['plugin-check', 'security', 'session-health']
const DETAILS = ['summary', 'standard', 'full']

/**
 * Schemastery schema is the single source of truth for defaults and validation.
 * Cordis validates it at load time; `Config(raw)` also normalizes direct calls.
 */
export const Config = Schema.object({
  domains: Schema.array(Schema.union(DOMAINS)).default([...DOMAINS]),
  pluginCheckRoots: Schema.array(Schema.string()).default([]),
  allowedRoots: Schema.array(Schema.string()).default([]),
  allowedEndpoints: Schema.array(Schema.string()).default([]),
  includeSourceScan: Schema.boolean().default(false),
  detail: Schema.union(DETAILS).default('standard'),
  strict: Schema.boolean().default(false),
  sessionDeep: Schema.boolean().default(false),
  maxFiles: Schema.natural().min(1).default(2000),
  maxBytes: Schema.natural().min(1).default(64 * 1024 * 1024),
  maxFindings: Schema.natural().min(1).default(500),
  dshVersion: Schema.string().default(process.env.DSH_VERSION ?? '0.2.1-rc.5'),
})

function normalizeConfig(raw = {}) {
  const config = Config(raw)
  return {
    ...config,
    pluginCheckRoots: config.pluginCheckRoots.map(value => path.resolve(value)),
    allowedRoots: config.allowedRoots.map(value => path.resolve(value)),
    allowedEndpoints: [...config.allowedEndpoints],
  }
}

function validateArgs(args, spec) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('arguments must be an object')
  for (const key of Object.keys(args)) if (!Object.hasOwn(spec, key)) throw new Error(`unknown argument: ${key}`)
  for (const [key, rule] of Object.entries(spec)) {
    const value = args[key]
    if (value === undefined) {
      if (rule.required === true) throw new Error(`missing required argument: ${key}`)
      continue
    }
    if (rule.type === 'string' && typeof value !== 'string') throw new Error(`argument ${key} must be a string`)
    if (rule.type === 'boolean' && typeof value !== 'boolean') throw new Error(`argument ${key} must be a boolean`)
    if (rule.enum !== undefined && !rule.enum.includes(value)) throw new Error(`argument ${key} must be one of: ${rule.enum.join(', ')}`)
  }
  return args
}

const PLUGIN_CHECK_ARGS = {
  action: { type: 'string', required: true, enum: PLUGIN_CHECK_ACTIONS },
  path: { type: 'string' },
  strict: { type: 'boolean' },
}
const SECURITY_ARGS = {
  action: { type: 'string', required: true, enum: SECURITY_ACTIONS },
  root: { type: 'string' },
  profile: { type: 'string' },
  strict: { type: 'boolean' },
  detail: { type: 'boolean' },
  includeSourceScan: { type: 'boolean' },
}
const SESSION_ARGS = {
  action: { type: 'string', required: true, enum: SESSION_ACTIONS },
  path: { type: 'string' },
  deep: { type: 'boolean' },
  detail: { type: 'boolean' },
}

const REPORT_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    tool: { type: 'string' },
    version: { type: 'number' },
    verdict: { type: 'string' },
    riskVerdict: { type: 'string' },
    coverageVerdict: { type: 'string' },
    summary: { type: 'object', properties: {}, additionalProperties: true },
    findings: { type: 'array', items: { type: 'object', properties: {}, additionalProperties: true } },
    checks: { type: 'array', items: { type: 'object', properties: {}, additionalProperties: true } },
    reports: { type: 'array', items: { type: 'object', properties: {}, additionalProperties: true } },
    rules: { type: 'array', items: { type: 'object', properties: {}, additionalProperties: true } },
    detail: { type: 'array', items: { type: 'object', properties: {}, additionalProperties: true } },
  },
  additionalProperties: true,
}

function toolDefinition({ name: toolName, description, parameters, execute, timeoutMs }) {
  return {
    name: toolName,
    description,
    parameters,
    output: {
      schema: REPORT_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    execute,
    timeoutMs,
    isConcurrencySafe: () => true,
  }
}

async function pluginRoots(ctx, exec, config) {
  if (config.pluginCheckRoots.length > 0) return config.pluginCheckRoots
  const workingDirectory = ctx.get?.('workingDirectory')
  if (workingDirectory?.ensure !== undefined && exec?.agent !== undefined) {
    try { return [path.resolve(await workingDirectory.ensure(exec.agent, exec.signal))] } catch { /* fall through */ }
  }
  return [process.cwd()]
}

function makePluginCheckTool(ctx, config) {
  return toolDefinition({
    name: 'plugin_check',
    description: 'Read-only DSH plugin repository health check. Actions: check (one repository), scan (all dsh-* repositories under a parent), schema (rule catalog). Checks package manifest, dsh.bundle.patch, patch row ids, TypeScript build pitfalls, DSH 0.2 compatibility, and Profile Bundle install docs. Never builds or modifies the checked repository. path must stay inside pluginCheckRoots.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: PLUGIN_CHECK_ACTIONS, description: 'Operation to perform.' },
        path: { type: 'string', description: 'Repository directory (check) or parent directory (scan). Defaults to the agent working directory.' },
        strict: { type: 'boolean', description: 'Promote warnings to errors in the verdict. Default false.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    timeoutMs: 30_000,
    async execute(args, exec) {
      const input = validateArgs(args, PLUGIN_CHECK_ARGS)
      const roots = await pluginRoots(ctx, exec, config)
      return runPluginCheck(input, { roots, runtimeVersion: config.dshVersion, strict: input.strict === true || config.strict, signal: exec.signal })
    },
  })
}

function makeSecurityAuditTool(ctx, config) {
  return toolDefinition({
    name: 'security_audit',
    description: 'Read-only local DSH security audit. Actions: scan_config (profile patch, credentials metadata, environment references), scan_plugins (profile bundles/dependencies, provenance, install scripts, optional source capabilities), scan_sessions (session structure and zstd frame health), scan_network (listener/URL/CORS config only; never probes), scan_logs (secret-like patterns in $DSH_HOME/logs), scan_skills (SKILL.md/frontmatter/duplicate names/script capabilities), scan_mcp (MCP client rows: stdio command, remote URL, headers; never connects), report (all seven), rules (catalog). Secrets appear only as kind/length/HMAC fingerprint/path/line. Never modifies files, never executes plugins, never connects to remote targets.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: SECURITY_ACTIONS, description: 'Audit action.' },
        root: { type: 'string', description: 'Optional root; must equal $DSH_HOME or an admin-declared allowedRoot.' },
        profile: { type: 'string', description: 'Limit to one profile name.' },
        strict: { type: 'boolean', description: 'Strict verdict: medium findings also fail.' },
        detail: { type: 'boolean', description: 'true returns findings; false returns summary.' },
        includeSourceScan: { type: 'boolean', description: 'Enable static source capability scanning.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    timeoutMs: 30_000,
    async execute(args, exec) {
      const input = validateArgs(args, SECURITY_ARGS)
      return runSecurityAudit(input, {
        fixedRoot: resolveDshHome(),
        allowedRoots: config.allowedRoots,
        allowedEndpoints: config.allowedEndpoints,
        includeSourceScan: config.includeSourceScan,
        detail: config.detail === 'full' ? 'full' : 'summary',
        dshVersion: config.dshVersion,
        maxFindings: config.maxFindings,
        maxBytes: config.maxBytes,
        signal: exec.signal,
        ctx,
      })
    },
  })
}

function makeSessionHealthTool(ctx, config) {
  return toolDefinition({
    name: 'session_health',
    description: 'Read-only DSH session integrity diagnostics. Actions: scan (all sessions), file (one session by id or absolute path inside the sessions root), stats (summary only). Detects v3/v4 zstd sessions, torn frames, invalid magic, reserved headers/blocks, empty sessions, oversized single frames, stray temp files, and optional deep turn/tool statistics. Never modifies or deletes files.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: SESSION_ACTIONS, description: 'Operation to perform.' },
        path: { type: 'string', description: 'Session id or absolute file path inside the sessions root (file action).' },
        deep: { type: 'boolean', description: 'Decode event statistics. Default from config sessionDeep.' },
        detail: { type: 'boolean', description: 'List abnormal files (default true for scan).' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    timeoutMs: 30_000,
    async execute(args, exec) {
      const input = validateArgs(args, SESSION_ARGS)
      return runSessionHealth(input, { root: path.join(resolveDshHome(), 'sessions'), sessionDeep: config.sessionDeep, maxFiles: config.maxFiles, maxBytes: config.maxBytes, signal: exec.signal, ctx })
    },
  })
}

export function apply(ctx, config = {}) {
  const normalized = normalizeConfig(config)
  const domains = new Set(normalized.domains)
  if (domains.has('plugin-check')) ctx.tools.register(makePluginCheckTool(ctx, normalized))
  if (domains.has('security')) ctx.tools.register(makeSecurityAuditTool(ctx, normalized))
  if (domains.has('session-health')) ctx.tools.register(makeSessionHealthTool(ctx, normalized))
}

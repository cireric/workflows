/**
 * Shared report model and verdict rules.
 * @module dsh-runtime-doctor/core/report
 */
export const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 }
const STATE_ORDER = { finding: 0, error: 1, skipped: 2, pass: 3 }

export function finding(input) {
  return {
    code: input.code,
    severity: input.severity,
    category: input.category,
    subject: input.subject,
    ...(input.evidence === undefined ? {} : { evidence: input.evidence }),
    exposure: input.exposure,
    recommendation: input.recommendation,
    confidence: input.confidence ?? 'medium',
    ruleVersion: input.ruleVersion ?? 1,
  }
}

export function check(input) {
  return {
    code: input.code,
    state: input.state,
    subject: input.subject,
    severity: input.severity ?? 'info',
    ...(input.critical === true ? { critical: true } : {}),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
    ...(input.skipReason === undefined ? {} : { skipReason: input.skipReason }),
  }
}

export function computeRiskVerdict(findings, strict = false) {
  if (findings.some(f => f.severity === 'critical' || f.severity === 'high')) return 'fail'
  if (findings.some(f => f.severity === 'medium')) return strict ? 'fail' : 'warning'
  if (findings.some(f => f.severity === 'low')) return 'warning'
  return 'pass'
}

export function computeCoverageVerdict(checks) {
  for (const item of checks) {
    if (item.code === 'internal-error' && item.state === 'error') return 'incomplete'
    if (item.critical !== true) continue
    if (item.state === 'error') return 'incomplete'
    if (item.state === 'skipped' && (item.skipReason === 'platform' || item.skipReason === 'permission')) return 'incomplete'
  }
  return 'complete'
}

export function computeVerdict(risk, coverage) {
  if (risk === 'fail') return 'fail'
  if (coverage === 'incomplete') return 'incomplete'
  if (risk === 'warning') return 'warning'
  return 'pass'
}

export function summarize(findings, checks) {
  const summary = { critical: 0, high: 0, medium: 0, low: 0, info: 0, passed: 0, skipped: 0, errors: 0 }
  for (const item of findings) summary[item.severity] = (summary[item.severity] ?? 0) + 1
  for (const item of checks) {
    if (item.state === 'pass') summary.passed += 1
    else if (item.state === 'skipped') summary.skipped += 1
    else if (item.state === 'error') summary.errors += 1
  }
  return summary
}

export function sortFindings(findings) {
  return [...findings].sort((a, b) => (
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    || a.category.localeCompare(b.category)
    || a.code.localeCompare(b.code)
    || a.subject.localeCompare(b.subject)
    || String(a.evidence?.path ?? '').localeCompare(String(b.evidence?.path ?? ''))
    || (a.evidence?.line ?? 0) - (b.evidence?.line ?? 0)
  ))
}

export function sortChecks(checks) {
  return [...checks].sort((a, b) => (
    a.code.localeCompare(b.code) || a.subject.localeCompare(b.subject) || STATE_ORDER[a.state] - STATE_ORDER[b.state]
  ))
}

export function buildReport(input) {
  const maxFindings = input.maxFindings ?? 500
  let findings = sortFindings(input.findings)
  const checks = sortChecks(input.checks)
  let truncated = input.truncated === true
  if (findings.length > maxFindings) { findings = findings.slice(0, maxFindings); truncated = true }
  const riskVerdict = computeRiskVerdict(findings, input.strict === true)
  const coverageVerdict = computeCoverageVerdict(checks)
  return {
    tool: input.tool,
    version: 1,
    dshVersion: input.dshVersion,
    platform: input.platform,
    scope: input.scope,
    verdict: computeVerdict(riskVerdict, coverageVerdict),
    riskVerdict,
    coverageVerdict,
    summary: summarize(findings, checks),
    findings,
    checks,
    truncated,
    limits: input.limits ?? {},
  }
}

export function applyDetail(report, detail = 'standard') {
  if (detail === 'full') return report
  if (detail === 'summary') return { ...report, findings: report.findings.slice(0, 10), checks: [] }
  return { ...report, checks: [] }
}

export function suggestionFor(code, detail = '') {
  const table = {
    'no-manifest': '创建 package.json（name/main/engines/peerDependencies/dsh.bundle.patch）',
    'invalid-name-format': 'name 使用合法 npm 包名（小写 scoped/unscoped）',
    'missing-main-or-types': 'main/types 指向仓库内实际存在的文件',
    'incomplete-files': 'files 包含入口文件与 cordis.patch.yml',
    'missing-peer': 'peerDependencies 声明 @deepseek-ai/cordis 和 @deepseek-ai/dsh-tools',
    'no-bundle-decl': 'package.json 增加 dsh.bundle.patch（string 或 string[]）',
    'no-patch': '创建 cordis.patch.yml 并在 dsh.bundle.patch 中声明',
    'malformed-patch': 'cordis.patch.yml 使用 - insert: 与 - id: 行，每个条目有唯一 id',
    'patch-name-mismatch': 'patch 条目 name 与 package.json name 保持一致',
    'duplicate-row-id': '同一 profile 内 row id 唯一',
    'core-row-id': '不要使用 tools/session/llm/web/permission 等官方核心 row id',
    'missing-profile-install-example': 'README 补 `dsh plugin --profile <p> add <plugin>` 示例',
    'manual-install-only': '改用标准 Profile Bundle 安装，并给出 dsh plugin 示例',
    'core-modification-required': '不要要求 git apply/cp 进 DSH 核心；改用 profile bundle',
    'invalid-engines-dsh': 'engines.dsh 使用合法 semver range',
    'incompatible-dsh': '升级插件或安装兼容当前 DSH 的版本',
    'no-source-entry': '创建 src/index.ts（或改为 JS bundle）',
    'no-tsconfig': '创建 tsconfig.json',
    'missing-ts-ext-imports': 'tsconfig 补 allowImportingTsExtensions: true',
    'missing-rewrite-imports': 'tsconfig 补 rewriteRelativeImportExtensions: true',
    'stale-ts-imports': '重新构建 lib，确保产物相对导入是 .js',
    'no-build-script': '补 scripts.build / scripts.prepack（Git 安装补 prepare）',
    'no-build-entry': '补构建脚本或提交可运行入口',
    'secret-in-settings': '把秘密移到凭据存储，并轮换已暴露值',
    'inline-private-key': '移除私钥并轮换',
    'legacy-settings-imported': '确认迁移完成后删除 settings.yaml.imported 或轮换其中秘密',
    'credential-file-permissions': '把凭据文件权限收紧到仅所有者',
    'env-expansion-missing': '设置变量或提供安全 fallback',
    'profile-path-outside-root': '把 link/patch/root 指回 $DSH_HOME 内',
    'plugin-unresolved': '安装缺失插件或修正 source',
    'plugin-unpinned-git': '把 git 来源固定到 commit/tag',
    'plugin-workspace-runtime': '运行依赖改用固定版本或固定 commit',
    'plugin-package-mismatch': 'patch name 与解析包名保持一致',
    'plugin-official-scope-misuse': '第三方包不要使用 @deepseek-ai/ scope',
    'install-script': '审查安装脚本；优先无 lifecycle script 的包',
    'install-build-approved': '审查 allowBuilds 中已批准的包，确认构建脚本可信',
    'install-build-pending': '为 allowBuilds 中的包显式决定 true/false',
    'plugin-version-exemption': '确认豁免版本仍在维护；能升级就撤销豁免',
    'secret-like-file': '确认文件是模板而非真实秘密；从发布包排除',
    'session-root-permissions': '把 sessions 目录收紧到仅所有者',
    'session-file-permissions': '把会话文件收紧到仅所有者',
    'session-symlink': '移除 sessions 下的 symlink/junction',
    'session-non-zstd': '确认文件是真实会话；必要时运行 session_health 诊断',
    'session-torn-frame': 'DSH 通常会在下次写入时修复 torn tail；先备份再处理',
    'session-invalid-magic': '帧边界损坏；先备份，不要直接删除',
    'session-reserved-header': '帧头保留位损坏；先备份',
    'session-reserved-block': '保留 block 类型损坏；先备份',
    'session-empty': '0 字节文件；确认后清理',
    'session-empty-session': '仅 header 且长期未更新；确认后清理',
    'session-oversized-single-frame': '单帧异常大；确认是否为异常写入',
    'session-interrupted': '有 turn/start 无 turn/end；DSH 加载时会补合成结束事件',
    'session-stray-file': '临时/残留文件；确认后清理',
    'session-migration-required': '旧格式会话；读取时会迁移，建议备份后观察',
    'session-deep-corrupt': '深度解码失败；先备份',
    'session-deep-read-error': '读取失败；检查权限/锁',
    'session-deep-skipped-large': '文件过大，仅做帧级扫描',
    'plaintext-external-endpoint': '改用 HTTPS',
    'external-credential-target': '使用凭据引用，核对 endpoint allowlist',
    'plaintext-http-external': '改用 HTTPS',
    'listen-all-interfaces': '绑定 loopback 或配置认证',
    'missing-auth-on-exposed-service': '要求认证或限制为 loopback',
    'weak-cors': '限制允许的 origin',
    'external-model-discovery': '把 endpoint 加入 allowlist 或使用 loopback',
    'webserver-non-loopback': '确认确实需要网络暴露；否则绑定 loopback',
    'webserver-plaintext-external': '非 loopback 监听应启用 TLS',
    'internal-error': '重跑该 action；若持续失败，记录脱敏后的错误',
  }
  return table[code] ?? `处理问题 ${code}${detail ? `: ${detail}` : ''}`
}

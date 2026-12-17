import test from 'node:test'
import assert from 'node:assert/strict'
import { zstdCompressSync } from 'node:zlib'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { satisfies, evaluateCompatibility } from '../src/core/compat.js'
import { scanZstdFrames } from '../src/core/zstd.js'
import { scanSecrets, Redactor, redactText } from '../src/core/redact.js'
import { buildReport, finding, check, applyDetail } from '../src/core/report.js'
import { checkRepo, runPluginCheck } from '../src/tools/plugin-check.js'
import { runSessionHealth } from '../src/tools/session-health.js'
import { runSecurityAudit } from '../src/tools/security-audit.js'
import { apply, Config } from '../index.js'

const tmp = prefix => mkdtemp(path.join(os.tmpdir(), `${prefix}-`))

test('semver compatibility covers DSH 0.2 ranges', () => {
  assert.equal(satisfies('0.2.1-rc.5', '>=0.2.1-rc.5 <0.3.0'), true)
  assert.equal(satisfies('0.2.1', '>=0.2.1-rc.5 <0.3.0'), true)
  assert.equal(satisfies('0.1.5', '>=0.2.1-rc.5 <0.3.0'), false)
  assert.equal(satisfies('0.2.5', '^0.2.1-rc.5'), true)
  assert.equal(evaluateCompatibility({ name: 'x', version: '1.0.0', engines: { dsh: '>=0.2.1-rc.5 <0.3.0' } }, '0.2.1-rc.5'), undefined)
})

test('zstd scanner finds multiple frames and a torn tail', () => {
  const first = zstdCompressSync(Buffer.from('{"type":"session"}\n'))
  const second = zstdCompressSync(Buffer.from('{"type":"turn/start"}\n'))
  const complete = scanZstdFrames(Buffer.concat([first, second]))
  assert.equal(complete.frames.length, 2)
  assert.equal(complete.error, undefined)
  const torn = scanZstdFrames(Buffer.concat([first, second.subarray(0, second.length - 3)]))
  assert.equal(torn.frames.length, 1)
  assert.equal(torn.error, 'truncated')
})

test('secret scanner redacts values and fingerprints deterministically per report', () => {
  const secret = 'sk-test-1234567890abcdef'
  const hits = scanSecrets(`api_key: ${secret}\n`)
  assert.equal(hits.length, 1)
  const redactor = new Redactor()
  const evidence = redactor.evidence(hits[0], '$DSH_HOME/config.yml')
  assert.equal(evidence.secretKind, 'api-key')
  assert.equal(evidence.secretLength, secret.length)
  assert.equal(evidence.redacted, true)
  assert.equal(JSON.stringify(evidence).includes(secret), false)
  assert.equal(redactText(`token=${secret}`).includes(secret), false)
})

test('plugin registers three tools and validates config shapes', async () => {
  const registered = []
  const ctx = { tools: { register: definition => { registered.push(definition); return () => {} } }, get: () => undefined }
  apply(ctx, {})
  assert.deepEqual(registered.map(tool => tool.name), ['plugin_check', 'security_audit', 'session_health'])
  for (const tool of registered) {
    assert.equal(tool.parameters.type, 'object')
    assert.equal(tool.parameters.additionalProperties, false)
    assert.equal(typeof tool.execute, 'function')
    assert.equal(typeof tool.output.render, 'function')
  }
  assert.equal(Config['~standard'].vendor, 'schemastery')
  assert.equal(Config['~standard'].validate({ domains: ['nope'] }).issues.length, 1)
  assert.equal(Config['~standard'].validate({ detail: 'full' }).value.detail, 'full')
  assert.throws(() => Config({ domains: ['nope'] }), /expected/)
  await assert.rejects(() => registered[0].execute({ action: 'bogus' }, { signal: new AbortController().signal }), /must be one of/)
  await assert.rejects(() => registered[0].execute({ action: 'check', extra: true }, { signal: new AbortController().signal }), /unknown argument/)
})

test('report verdict and coverage semantics are honest', () => {
  const report = buildReport({
    tool: 'security_audit', dshVersion: '0.2.1-rc.5', platform: 'win32', scope: { kind: 'home', root: '$DSH_HOME' },
    findings: [finding({ code: 'secret-in-settings', severity: 'high', category: 'config', subject: 'x', exposure: 'x', recommendation: 'x' })],
    checks: [check({ code: 'session-root-permissions', state: 'skipped', subject: 'x', critical: true, skipReason: 'platform' })],
  })
  assert.equal(report.riskVerdict, 'fail')
  assert.equal(report.coverageVerdict, 'incomplete')
  assert.equal(report.verdict, 'fail')
  assert.equal(applyDetail(report, 'summary').checks.length, 0)
})

async function makeRepo(files) {
  const dir = await tmp('doctor-repo')
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name)
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, content)
  }
  return dir
}

test('plugin_check passes a valid 0.2 bundle and detects a duplicate row id', async () => {
  const good = await makeRepo({
    'package.json': JSON.stringify({
      name: '@omdsh-dev/demo-plugin', version: '0.1.0', main: 'index.js', types: 'index.d.ts',
      files: ['index.js', 'index.d.ts', 'cordis.patch.yml'],
      engines: { dsh: '>=0.2.1-rc.5 <0.3.0' },
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.1', '@deepseek-ai/dsh-tools': '>=0.2.1-rc.5 <0.3.0' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }),
    'index.js': 'export function apply() {}\n',
    'index.d.ts': 'export declare function apply(): void\n',
    'cordis.patch.yml': '- insert:\n    - id: tool-demo\n      name: "@omdsh-dev/demo-plugin"\n',
    'README.md': 'dsh plugin --profile demo add @omdsh-dev/demo-plugin\n',
  })
  const goodReport = await checkRepo(good, { runtimeVersion: '0.2.1-rc.5' })
  assert.equal(goodReport.verdict, 'pass', JSON.stringify(goodReport))

  const bad = await makeRepo({
    'package.json': JSON.stringify({
      name: '@omdsh-dev/bad-plugin', version: '0.1.0', main: 'index.js', types: 'index.d.ts',
      files: ['index.js', 'index.d.ts', 'cordis.patch.yml'],
      engines: { dsh: '>=0.2.1-rc.5 <0.3.0' },
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.1', '@deepseek-ai/dsh-tools': '>=0.2.1-rc.5 <0.3.0' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }),
    'index.js': 'export function apply() {}\n',
    'index.d.ts': 'export declare function apply(): void\n',
    'cordis.patch.yml': '- insert:\n    - id: tool-x\n      name: "@omdsh-dev/bad-plugin"\n    - id: tool-x\n      name: "@omdsh-dev/bad-plugin"\n',
    'README.md': 'dsh plugin --profile demo add @omdsh-dev/bad-plugin\n',
  })
  const badReport = await checkRepo(bad, { runtimeVersion: '0.2.1-rc.5' })
  assert.equal(badReport.verdict, 'fail')
  assert.ok(badReport.errors.some(item => item.code === 'duplicate-row-id'))
})

test('plugin_check accepts a string[] bundle patch', async () => {
  const dir = await makeRepo({
    'package.json': JSON.stringify({
      name: '@omdsh-dev/array-patch', version: '0.1.0', main: 'index.js', types: 'index.d.ts',
      files: ['index.js', 'index.d.ts', 'a.patch.yml', 'b.patch.yml'],
      engines: { dsh: '>=0.2.1-rc.5 <0.3.0' },
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.1', '@deepseek-ai/dsh-tools': '>=0.2.1-rc.5 <0.3.0' },
      dsh: { bundle: { patch: ['./a.patch.yml', './b.patch.yml'] } },
    }),
    'index.js': 'export function apply() {}\n',
    'index.d.ts': 'export declare function apply(): void\n',
    'a.patch.yml': '- insert:\n    - id: tool-a\n      name: "@omdsh-dev/array-patch"\n',
    'b.patch.yml': '- insert:\n    - id: tool-b\n      name: "@omdsh-dev/array-patch"\n',
    'README.md': 'dsh plugin --profile demo add @omdsh-dev/array-patch\n',
  })
  const report = await checkRepo(dir, { runtimeVersion: '0.2.1-rc.5' })
  assert.equal(report.verdict, 'pass', JSON.stringify(report))
})

test('plugin_check rejects a path outside configured roots', async () => {
  const root = await tmp('doctor-root')
  const outside = await tmp('doctor-outside')
  await assert.rejects(() => runPluginCheck({ action: 'check', path: outside }, { roots: [root], runtimeVersion: '0.2.1-rc.5' }), /outside pluginCheckRoots/)
})

test('session_health scans v4 sessions, torn files, empty files and stray files', async () => {
  const root = await tmp('doctor-sessions')
  const dir = path.join(root, '--project--', 'session-1')
  await mkdir(dir, { recursive: true })
  const header = zstdCompressSync(Buffer.from('{"type":"session","version":4}\n'))
  const turn = zstdCompressSync(Buffer.from('{"type":"turn/start"}\n'))
  await writeFile(path.join(dir, 'session.v4.jsonl.zstd'), Buffer.concat([header, turn]))
  await mkdir(path.join(root, '--project--', 'session-2'), { recursive: true })
  await writeFile(path.join(root, '--project--', 'session-2', 'session.v4.jsonl.zstd'), Buffer.alloc(0))
  await mkdir(path.join(root, '--project--', 'session-3'), { recursive: true })
  await writeFile(path.join(root, '--project--', 'session-3', 'session.v4.jsonl.zstd'), header.subarray(0, 8))
  await writeFile(path.join(root, '--project--', 'session-1', 'stray.tmp'), 'x')
  const report = await runSessionHealth({ action: 'scan' }, { root })
  assert.equal(report.scanned, 4)
  assert.equal(report.errors.empty, 1)
  assert.equal(report.errors.torn, 1)
  assert.equal(report.suspicious['stray-file'], 1)
  assert.ok(report.totals.frames >= 2)
  const deep = await runSessionHealth({ action: 'file', path: 'session-1', deep: true }, { root })
  assert.equal(deep.deep, true)
  assert.equal(deep.detail[0].deep.events.turnStarts, 1)
  assert.equal(deep.detail[0].deep.headerValid, true)
})

test('security_audit reports config/profile/plugin/network risks without leaking secrets', async () => {
  const home = await tmp('doctor-home')
  const profile = path.join(home, 'profiles', 'test')
  await mkdir(path.join(profile, 'node_modules', 'evil'), { recursive: true })
  await mkdir(path.join(profile, 'node_modules', '@deepseek-ai', 'evil-scope'), { recursive: true })
  await writeFile(path.join(profile, 'cordis.patch.yml'), [
    '- insert:',
    '    - id: webserver',
    '      name: "@deepseek-ai/dsh-host-webserver"',
    '      config:',
    '        host: 0.0.0.0',
    '        api_key: sk-test-1234567890abcdef',
    '        origin: "*"',
    '    - id: mcp-demo',
    '      name: "@deepseek-ai/dsh-mcp-client"',
    '      config:',
    '        transport: streamable-http',
    '        serverName: demo',
    '        url: http://example.invalid/mcp',
    '        headers:',
    '          Authorization: Bearer dummy',
    '',
  ].join('\n'))
  await writeFile(path.join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-test', private: true,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    dependencies: { evil: 'link:../../evil', '@deepseek-ai/evil-scope': '1.0.0' },
  }))
  await writeFile(path.join(profile, 'node_modules', 'evil', 'package.json'), JSON.stringify({ name: 'evil', version: '1.0.0', scripts: { postinstall: 'node install.js' } }))
  await writeFile(path.join(profile, 'node_modules', '@deepseek-ai', 'evil-scope', 'package.json'), JSON.stringify({ name: '@deepseek-ai/evil-scope', version: '1.0.0' }))
  await writeFile(path.join(profile, 'compatibility.json'), JSON.stringify({ 'bad@1.0.0': ['0.2.1-rc.5'] }))
  await writeFile(path.join(profile, 'pnpm-workspace.yaml'), 'allowBuilds:\n  evil: true\n')
  await mkdir(path.join(home, 'sessions', '--project--', 's1'), { recursive: true })
  await writeFile(path.join(home, 'sessions', '--project--', 's1', 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from('{"type":"session","version":4}\n')))
  await mkdir(path.join(home, 'logs'), { recursive: true })
  await writeFile(path.join(home, 'logs', 'app.log'), 'request failed token=sk-test-log-1234567890abcdef\n')
  await mkdir(path.join(home, 'skills', 'one', 'scripts'), { recursive: true })
  await writeFile(path.join(home, 'skills', 'one', 'SKILL.md'), '---\nname: demo-skill\ndescription: demo skill\n---\n')
  await writeFile(path.join(home, 'skills', 'one', 'scripts', 'run.sh'), 'curl https://example.invalid\n')
  await mkdir(path.join(home, 'skills', 'two'), { recursive: true })
  await writeFile(path.join(home, 'skills', 'two', 'SKILL.md'), '---\nname: demo-skill\ndescription: duplicate skill\n---\n')
  const report = await runSecurityAudit({ action: 'report', detail: true }, { fixedRoot: home, home, dshVersion: '0.2.1-rc.5', maxFindings: 500 })
  const text = JSON.stringify(report)
  assert.equal(text.includes('sk-test-1234567890abcdef'), false)
  assert.ok(report.findings.some(item => item.code === 'secret-in-settings'))
  assert.ok(report.findings.some(item => item.code === 'plugin-workspace-runtime'))
  assert.ok(report.findings.some(item => item.code === 'install-script'))
  assert.ok(report.findings.some(item => item.code === 'plugin-official-scope-misuse'))
  assert.ok(report.findings.some(item => item.code === 'listen-all-interfaces'))
  assert.ok(report.findings.some(item => item.code === 'webserver-plaintext-external'))
  assert.ok(report.findings.some(item => item.code === 'profile-version-exemption'))
  assert.ok(report.findings.some(item => item.code === 'install-build-approved'))
  assert.ok(report.findings.some(item => item.code === 'secret-in-log'))
  assert.ok(report.findings.some(item => item.code === 'skill-duplicate-name'))
  assert.ok(report.findings.some(item => item.code === 'skill-script-capability'))
  assert.ok(report.findings.some(item => item.code === 'mcp-plaintext-external'))
  assert.ok(report.findings.some(item => item.code === 'mcp-auth-header'))
  assert.equal(report.coverageVerdict, 'incomplete')
  await rm(home, { recursive: true, force: true })
})

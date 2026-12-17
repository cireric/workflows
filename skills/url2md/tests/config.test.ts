import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { loadConfig } from '../src/config/load.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'
import { configSchema } from '../src/config/schema.ts'

const root = fileURLToPath(new URL('..', import.meta.url))

test('config.sample.yaml parses and covers every schema key', async () => {
  const samplePath = join(root, 'config.sample.yaml')
  const config = await loadConfig(samplePath)
  assert.equal(configSchema.parse({}).output_dir, 'output')
  assert.equal(typeof config.output_dir, 'string')
  assert.ok(config.output_dir.length > 0)
  const raw = parse(await readFile(samplePath, 'utf8')) as Record<string, unknown>
  assert.deepEqual(Object.keys(raw).sort(), Object.keys(configSchema.shape).sort())
})

test('all platform definitions are present', () => {
  for (const id of ['wechat', 'zhihu', 'jianshu', 'bilibili', 'sspai', 'reddit', 'x', 'generic'] as const) {
    assert.ok(PLATFORMS[id], `missing platform ${id}`)
    assert.ok(PLATFORMS[id].name)
  }
  assert.ok(PLATFORMS.zhihu.tail_noise_markers.includes('你也可以继续阅读'))
})

test('honours output_dir from the config file and keeps schema defaults elsewhere', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-config-'))
  try {
    const file = join(dir, 'config.yaml')
    await writeFile(file, 'output_dir: "/tmp/url2md-custom-inbox"\n', 'utf8')
    const config = await loadConfig(file)
    assert.equal(config.output_dir, '/tmp/url2md-custom-inbox')
    assert.equal(config.delay, 2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

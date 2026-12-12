import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crawlUrls } from '../src/app.ts'
import { loadConfig } from '../src/config/load.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'

const live = process.env.URL2MD_LIVE === '1'

test('live: generic blog', { skip: !live }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-live-'))
  try {
    const config = await loadConfig()
    const result = await crawlUrls(
      ['https://www.ruanyifeng.com/blog/2019/09/getting-started-with-github-actions.html'],
      config,
      { outputDir: dir },
    )
    assert.equal(result.status, 'ok')
    assert.deepEqual(result.errors, [])
    assert.ok(result.files.length > 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('live: zhihu column', { skip: !live }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-live-'))
  try {
    const config = await loadConfig()
    const result = await crawlUrls(
      ['https://zhuanlan.zhihu.com/p/1938293629455152167'],
      config,
      { outputDir: dir },
    )
    if (result.status !== 'ok' && result.errors.some((error) => /HTTP (403|429)/.test(error))) {
      t.skip('Zhihu blocked the live request (HTTP 403/429)')
      return
    }
    assert.equal(result.status, 'ok')
    assert.deepEqual(result.errors, [])
    assert.ok(result.files.length > 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('live: x post with inline article', { skip: !live }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'url2md-live-'))
  try {
    const config = await loadConfig()
    const result = await crawlUrls(
      ['https://x.com/SUOHA_AI/status/2129810628533440681'],
      config,
      { outputDir: dir },
    )
    assert.equal(result.status, 'ok')
    assert.ok(result.files.length > 0)
    const file = await readFile(result.files[0]!, 'utf8')
    assert.match(file, /^platform: "x"$/m)
    assert.match(file, /提示词终极指南/)
    assert.match(file, /^## 三、/m)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

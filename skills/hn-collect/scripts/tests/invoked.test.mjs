import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, symlink, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isInvokedDirectly } from '../lib/invoked.mjs'

const ENTRY_POINTS = ['collect.mjs', 'query.mjs', 'curate.mjs', 'render.mjs', 'trigger-eval.mjs']

test('入口判据：真实路径与目录链接路径都成立', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'hn-invoked-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const realDir = join(dir, 'real')
  await mkdir(realDir)
  const realFile = join(realDir, 'cli.mjs')
  await writeFile(realFile, '')

  const linkDir = join(dir, 'link')
  try {
    await symlink(realDir, linkDir, 'junction')
  } catch (err) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(err.code)) {
      t.skip('本机不允许创建目录链接：' + err.code)
      return
    }
    throw err
  }

  const realUrl = pathToFileURL(realFile).href
  const linkUrl = pathToFileURL(join(linkDir, 'cli.mjs')).href
  const oldWay = (meta, entry) => meta === pathToFileURL(entry).href
  assert.equal(isInvokedDirectly(realUrl, join(realDir, 'cli.mjs')), true)
  assert.equal(isInvokedDirectly(realUrl, join(linkDir, 'cli.mjs')), true)
  assert.equal(isInvokedDirectly(linkUrl, join(linkDir, 'cli.mjs')), true)
  // 对照：旧判据在“Node 解析成真实路径”时会把链接调用判成 false，正是本次静默退出的原因。
  assert.equal(oldWay(realUrl, join(linkDir, 'cli.mjs')), false)
  assert.equal(isInvokedDirectly(realUrl, ''), false)
})

for (const file of ENTRY_POINTS) {
  test('入口脚本 ' + file + ' 使用统一判据', async () => {
    const src = await readFile(new URL('../' + file, import.meta.url), 'utf8')
    assert.ok(src.includes("from './lib/invoked.mjs'"), file + ' 缺少 helper 导入')
    assert.ok(src.includes('isInvokedDirectly(import.meta.url)'), file + ' 缺少入口判据')
    assert.ok(!src.includes('pathToFileURL(process.argv[1])'), file + ' 仍含旧判据')
  })
}

test('入口路径不可解析时显式抛错', () => {
  const missing = join(tmpdir(), 'hn-invoked-missing.mjs')
  assert.throws(() => isInvokedDirectly(pathToFileURL(missing).href, missing))
})

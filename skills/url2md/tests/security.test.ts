import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { BrowserManager } from '../src/browser/manager.ts'
import { filterArticleLinks } from '../src/app.ts'
import { testConfig } from './helpers.ts'
import { PLATFORMS } from '../src/platforms/registry.ts'
import {
  detectImageType,
  downloadImages,
  isPrivateIp,
  isSafeImageUrl,
} from '../src/output/images.ts'
import { isHttpUrl } from '../src/url.ts'

test('isHttpUrl rejects local and executable schemes', () => {
  assert.equal(isHttpUrl('https://example.com/post'), true)
  assert.equal(isHttpUrl('http://example.com/post'), true)
  assert.equal(isHttpUrl('file:///etc/hosts'), false)
  assert.equal(isHttpUrl('javascript:alert(1)'), false)
  assert.equal(isHttpUrl('data:text/html,hi'), false)
})

test('list candidates are restricted to http(s) article links', async () => {
  const links = [
    'file:///tmp/sspai.com/post/secret.html',
    'https://sspai.com/post/1',
    'javascript:alert(1)',
    'https://example.com/not-an-article',
  ]
  assert.deepEqual(
    filterArticleLinks(links, PLATFORMS.sspai).map((link) => link.toString()),
    ['https://sspai.com/post/1'],
  )
})

test('BrowserManager.goto rejects non-http schemes before navigation', async () => {
  const config = testConfig()
  const manager = new BrowserManager(config)
  let calls = 0
  const page = {
    goto: async () => {
      calls += 1
      return null
    },
  } as unknown as Page
  await assert.rejects(
    manager.goto(page, 'file:///etc/hosts', 'domcontentloaded'),
    /unsupported URL scheme/,
  )
  assert.equal(calls, 0)

  const failingPage = {
    on() {},
    off() {},
    goto: async () => {
      throw new Error('net::ERR at http://LOCALHOST:59998/%E4%B8%AD%E6%96%87?accessToken=SECRET123')
    },
  } as unknown as Page
  await assert.rejects(
    manager.goto(failingPage, 'http://LOCALHOST:59998/%E4%B8%AD%E6%96%87?accessToken=SECRET123', 'domcontentloaded'),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      assert.doesNotMatch(message, /SECRET123/)
      return true
    },
  )
})

test('image SSRF guards reject local, private, and credential URLs', () => {
  assert.equal(isSafeImageUrl('https://example.com/a.jpg'), true)
  assert.equal(isSafeImageUrl('file:///etc/passwd'), false)
  assert.equal(isSafeImageUrl('http://127.0.0.1/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://localhost/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://10.0.0.1/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://169.254.169.254/latest/meta-data'), false)
  assert.equal(isSafeImageUrl('http://[::ffff:127.0.0.1]:123/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[::ffff:7f00:1]:123/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[::ffff:a9fe:a9fe]/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[::127.0.0.1]/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[::ffff:0:7f00:1]/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[64:ff9b::7f00:1]/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[64:ff9b:1::7f00:1]/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[64:ff9b:1:7f00:1::]/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[2002:7f00:1::]/a.jpg'), false)
  assert.equal(isSafeImageUrl('http://[fec0::1]/a.jpg'), false)
  assert.equal(isSafeImageUrl('https://user:pass@example.com/a.jpg'), false)
})

test('private IP classification covers loopback, RFC1918, link-local and IPv6', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fe80::1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::127.0.0.1', '::ffff:0:7f00:1', '64:ff9b::7f00:1', '64:ff9b:1::7f00:1', '64:ff9b:1:7f00:1::', '2002:7f00:1::', 'fec0::1']) {
    assert.equal(isPrivateIp(ip), true, ip)
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) {
    assert.equal(isPrivateIp(ip), false, ip)
  }
})

test('image content type and magic bytes must agree', () => {
  assert.equal(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'), 'jpg')
  assert.equal(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/png'), 'png')
  assert.equal(detectImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38]), 'image/gif'), 'gif')
  assert.equal(detectImageType(new TextEncoder().encode('not an image'), 'image/jpeg'), undefined)
  assert.equal(detectImageType(new Uint8Array([0xff, 0xd8, 0xff]), 'text/plain'), undefined)
  assert.equal(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/jpeg'), undefined)
})

test('images_dir cannot escape output_dir and unsafe images are skipped', async () => {
  const config = testConfig()
  const dir = await mkdtemp(join(tmpdir(), 'url2md-security-'))
  try {
    await assert.rejects(
      downloadImages(['https://example.com/a.jpg'], dir, 'https://example.com', {
        ...config,
        images_dir: '../outside-images',
      }),
      /images_dir must be inside output_dir/,
    )
    assert.deepEqual(
      await downloadImages(
        ['http://127.0.0.1:1/a.jpg', 'http://[::ffff:7f00:1]:1/a.jpg', 'http://[::127.0.0.1]:1/a.jpg'],
        dir,
        'https://example.com',
        config,
      ),
      { imageMap: {}, warnings: ['image_unsafe'] },
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

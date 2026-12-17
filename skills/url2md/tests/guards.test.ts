import test from 'node:test'
import assert from 'node:assert/strict'
import { detectAccessBlock } from '../src/browser/guards.ts'

test('detects login URLs and block titles', () => {
  assert.equal(detectAccessBlock('https://x.com/i/flow/login', '', ''), 'login URL (\\/i\\/flow\\/login)')
  assert.equal(detectAccessBlock('https://example.com/login', '', ''), 'login URL (\\/login(?:[/?#]|$))')
  assert.equal(detectAccessBlock('https://example.com/post', 'Just a moment...', ''), 'just a moment')
  assert.equal(detectAccessBlock('https://example.com/post', '验证码', ''), '验证码')
  assert.equal(detectAccessBlock('https://example.com/post', '验证码 - 知乎', ''), '验证码')
  assert.equal(detectAccessBlock('https://example.com/post', 'Please verify you are human', ''), undefined)
})

test('does not block ordinary article titles', () => {
  assert.equal(detectAccessBlock('https://example.com/post', '登录流程详解', '本文介绍登录流程。'), undefined)
  assert.equal(detectAccessBlock('https://example.com/post', '验证码技术详解', '本文介绍验证码。'), undefined)
  assert.equal(detectAccessBlock('https://example.com/post', 'NSFW 内容治理', '本文讨论 NSFW 内容。'), undefined)
})

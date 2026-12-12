import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeUrl, redactTextUrls, redactUrl } from '../src/url.ts'

test('normalizeUrl keeps identity params and drops attribution and secrets', () => {
  assert.equal(
    normalizeUrl('https://example.com/a?from=business&utm_source=feed&token=secret&spm=1'),
    'https://example.com/a?from=business',
  )
  assert.equal(normalizeUrl('https://mp.weixin.qq.com/s/abc?from=business'), 'https://mp.weixin.qq.com/s/abc')
  assert.equal(
    normalizeUrl('https://user:pass@www.EXAMPLE.com/a?b=2&a=1&fbclid=x#part'),
    'https://example.com/a?a=1&b=2',
  )
  assert.equal(normalizeUrl('https://EXAMPLE.com/a#section'), 'https://example.com/a')
  assert.equal(normalizeUrl('https://example.com/a?accessToken=SECRET&utm_medium=x'), 'https://example.com/a')
  assert.equal(
    normalizeUrl('https://example.com/a?client_secret=SECRET#access_token=FRAGMENT'),
    'https://example.com/a',
  )
})

test('query-addressed articles keep distinct dedupe keys', () => {
  const first = 'https://mp.weixin.qq.com/s?__biz=MzA5&mid=2650000001&idx=1&sn=aaaa1111'
  const second = 'https://mp.weixin.qq.com/s?__biz=MzA5&mid=2650000002&idx=1&sn=bbbb2222'
  const firstUrl = new URL(normalizeUrl(first))
  assert.equal(firstUrl.searchParams.get('__biz'), 'MzA5')
  assert.equal(firstUrl.searchParams.get('mid'), '2650000001')
  assert.equal(firstUrl.searchParams.get('idx'), '1')
  assert.equal(firstUrl.searchParams.get('sn'), 'aaaa1111')
  assert.notEqual(normalizeUrl(first), normalizeUrl(second))
})

test('share flags are stripped only where they are tracking', () => {
  assert.equal(normalizeUrl('https://x.com/user/status/1?s=20&t=abc'), 'https://x.com/user/status/1')
  assert.equal(normalizeUrl('https://example.com/a?s=keep'), 'https://example.com/a?s=keep')
})

test('redactUrl hides credentials and sensitive query values', () => {
  const redacted = redactUrl('https://user:pass@example.com/a?token=secret&ticket=T&sessionid=S&accessToken=AT&clientSecret=CS&api-key=AK&X-Amz-Signature=AS&ok=1')
  assert.doesNotMatch(redacted, /user|pass|secret|AT|CS|AK|AS|T&|S&/)
  assert.doesNotMatch(redacted, /\?/)
  assert.match(redacted, /example\.com\/a/)
  assert.equal(redactUrl('not a url token=SECRET'), '[invalid-url]')
  const text = redactTextUrls('page.goto: net::ERR at http://LOCALHOST:59998/%E4%B8%AD%E6%96%87?accessToken=SECRET123')
  assert.doesNotMatch(text, /SECRET123/)
  assert.doesNotMatch(
    redactTextUrls('page.goto: at https://example.com/a?next=https://evil.test/?privateKey=SECRET'),
    /SECRET/,
  )
  assert.doesNotMatch(redactUrl('https://example.com/a#access_token=SECRET'), /SECRET/)
})

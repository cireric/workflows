import test from 'node:test'
import assert from 'node:assert/strict'
import { urlKey } from '../lib/urlkey.mjs'

test('追踪参数被剥离', () => {
  assert.equal(urlKey('https://www.Example.com/a/?utm_source=x&utm_medium=y#c'), 'example.com/a')
})

test('非追踪查询参数保留（查询串即身份）', () => {
  assert.notEqual(urlKey('https://youtube.com/watch?v=A'), urlKey('https://youtube.com/watch?v=B'))
  assert.equal(urlKey('https://youtube.com/watch?v=A&utm_source=x'), 'youtube.com/watch?v=A')
})

test('无外链帖用 hn:<id>', () => {
  assert.equal(urlKey(undefined, '50019911'), 'hn:50019911')
  assert.equal(urlKey('', '42'), 'hn:42')
  assert.equal(urlKey(null, '7'), 'hn:7')
})

test('末尾斜杠与协议不影响 key', () => {
  assert.equal(urlKey('http://a.com/b/'), urlKey('https://a.com/b'))
})

test('主机名小写、www 前缀去掉', () => {
  assert.equal(urlKey('https://WWW.Example.COM/Path'), 'example.com/Path')
})

test('fragment 被剥掉', () => {
  assert.equal(urlKey('https://a.com/b#section'), 'a.com/b')
})

test('根路径归一为空串而非 /', () => {
  assert.equal(urlKey('https://example.com/'), 'example.com')
})

test('无法解析的 URL 退化为去掉协议的原串', () => {
  assert.equal(urlKey('not a url'), 'not a url')
})

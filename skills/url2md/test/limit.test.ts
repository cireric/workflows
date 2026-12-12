import test from 'node:test'
import assert from 'node:assert/strict'
import { selectFreshLinks } from '../src/app.ts'
import { normalizeUrl } from '../src/url.ts'

test('limit applies after filtering existing and duplicate links', () => {
  const old = 'https://example.com/old'
  const first = 'https://example.com/first'
  const second = 'https://example.com/second'
  const third = 'https://example.com/third'
  const index = new Map([[normalizeUrl(old), '/archive/old.md']])
  const result = selectFreshLinks([old, first, first + '?utm_source=x', second, third], index, 2)
  assert.deepEqual(result.fresh, [first, second])
  assert.deepEqual(result.skipped, [old])
})

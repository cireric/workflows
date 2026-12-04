import test from 'node:test';
import assert from 'node:assert/strict';
import { assertPageSize } from '../lib/guard.mjs';

test('条数过少直接报错', () => {
  assert.throws(() => assertPageSize(7, []), /疑似页面结构变化/);
});

test('与上次相比波动超过 30% 报错', () => {
  assert.throws(() => assertPageSize(10, [16]), /波动 38%/);
});

test('正常波动放行', () => {
  assert.doesNotThrow(() => assertPageSize(15, [16]));
  assert.doesNotThrow(() => assertPageSize(16, [16]));
  assert.doesNotThrow(() => assertPageSize(16, []));
});

import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'

const invalidStaleAfterSteps = [0, -1, 1.5, '10', Number.NaN]
const invalidPolicies = ['', 'parallel', 'single', 'auto ', 1]
const defaults = { staleAfterSteps: 10, parallelPolicy: 'parallel-safe', audit: false, guard: false }

test('Config is a Schemastery schema with defaults', () => {
  assert.equal(typeof plugin.Config, 'function')
  assert.deepEqual(plugin.Config({}), defaults)
  assert.deepEqual(plugin.Config(undefined), defaults)
  assert.deepEqual(plugin.Config({ staleAfterSteps: undefined }), defaults)
  const validated = plugin.Config['~standard'].validate({})
  assert.equal(validated.issues, undefined)
  assert.deepEqual(validated.value, defaults)
})

test('legal policy, audit and guard values are kept as given', () => {
  assert.deepEqual(plugin.Config({ staleAfterSteps: 1 }), { ...defaults, staleAfterSteps: 1 })
  assert.deepEqual(plugin.Config({ staleAfterSteps: 25 }), { ...defaults, staleAfterSteps: 25 })
  for (const parallelPolicy of ['auto', 'single-active', 'parallel-safe', 'off']) {
    assert.deepEqual(plugin.Config({ parallelPolicy }), { ...defaults, parallelPolicy })
  }
  assert.deepEqual(plugin.Config({ audit: true, guard: true }), {
    ...defaults,
    audit: true,
    guard: true,
  })
})

test('invalid staleAfterSteps values fail schema validation loudly', () => {
  for (const value of invalidStaleAfterSteps) {
    assert.throws(() => plugin.Config({ staleAfterSteps: value }), /staleAfterSteps/)
    const validated = plugin.Config['~standard'].validate({ staleAfterSteps: value })
    assert.ok(Array.isArray(validated.issues) && validated.issues.length > 0, String(value))
    assert.match(validated.issues[0].message, /staleAfterSteps/)
  }
})

test('invalid parallelPolicy values fail schema validation loudly', () => {
  for (const value of invalidPolicies) {
    assert.throws(() => plugin.Config({ parallelPolicy: value }), /parallelPolicy/)
    const validated = plugin.Config['~standard'].validate({ parallelPolicy: value })
    assert.ok(Array.isArray(validated.issues) && validated.issues.length > 0, String(value))
    assert.match(validated.issues[0].message, /parallelPolicy/)
  }
})

test('Config declares exactly the policy fields', () => {
  assert.deepEqual(Object.keys(plugin.Config.dict).sort(), ['audit', 'guard', 'parallelPolicy', 'staleAfterSteps'])
})

test('invalid staleAfterSteps fails at load instead of falling back to a default', async () => {
  for (const value of invalidStaleAfterSteps) {
    await assert.rejects(plugin.apply({}, { staleAfterSteps: value }), /staleAfterSteps/)
  }
})

test('maxStaleReminders is rejected at load with a migration message', async () => {
  const error = await plugin.apply({}, { maxStaleReminders: 3 }).then(
    () => { throw new Error('expected apply to reject') },
    reason => reason,
  )
  assert.match(error.message, /maxStaleReminders/)
  assert.match(error.message, /removed/i)
  assert.match(error.message, /staleAfterSteps/)
})

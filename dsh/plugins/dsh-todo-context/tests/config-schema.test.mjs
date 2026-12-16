import test from 'node:test'
import assert from 'node:assert/strict'
import * as plugin from '../index.js'

const invalidStaleAfterSteps = [0, -1, 1.5, '10', Number.NaN]

test('Config is a Schemastery schema that defaults a missing staleAfterSteps to 10', () => {
  assert.equal(typeof plugin.Config, 'function')
  assert.deepEqual(plugin.Config({}), { staleAfterSteps: 10 })
  assert.deepEqual(plugin.Config(undefined), { staleAfterSteps: 10 })
  assert.deepEqual(plugin.Config({ staleAfterSteps: undefined }), { staleAfterSteps: 10 })
  const validated = plugin.Config['~standard'].validate({})
  assert.equal(validated.issues, undefined)
  assert.deepEqual(validated.value, { staleAfterSteps: 10 })
})

test('a legal staleAfterSteps value is kept as given', () => {
  assert.deepEqual(plugin.Config({ staleAfterSteps: 1 }), { staleAfterSteps: 1 })
  assert.deepEqual(plugin.Config({ staleAfterSteps: 25 }), { staleAfterSteps: 25 })
})

test('invalid staleAfterSteps values fail schema validation loudly', () => {
  for (const value of invalidStaleAfterSteps) {
    assert.throws(() => plugin.Config({ staleAfterSteps: value }), /staleAfterSteps/)
    const validated = plugin.Config['~standard'].validate({ staleAfterSteps: value })
    assert.ok(Array.isArray(validated.issues) && validated.issues.length > 0, String(value))
    assert.match(validated.issues[0].message, /staleAfterSteps/)
  }
})

test('Config declares no switch other than staleAfterSteps', () => {
  assert.deepEqual(Object.keys(plugin.Config.dict), ['staleAfterSteps'])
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

import test from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { apply } from '../lib/index.js'

test('build output exists and registers the three tools', async () => {
  await access(new URL('../lib/index.js', import.meta.url))
  await access(new URL('../lib/index.d.ts', import.meta.url))
  const registered = []
  const ctx = { tools: { register: definition => { registered.push(definition); return () => {} } }, get: () => undefined }
  apply(ctx, {})
  assert.deepEqual(registered.map(tool => tool.name), ['plugin_check', 'security_audit', 'session_health'])
})

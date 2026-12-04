import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VOCAB } from '../lib/review.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

test('SKILL.md 的受控标签表与 VOCAB 完全一致', async () => {
  const md = await readFile(join(HERE, '..', '..', 'SKILL.md'), 'utf8')
  const section = md.split('## 受控标签')[1]?.split('\n## ')[0] ?? ''
  const docTags = [...section.matchAll(/^\| `([a-z]+)` \|/gm)].map((m) => m[1]).sort()
  assert.deepEqual(docTags, [...VOCAB].sort(), '新增/删除标签时，SKILL.md 表格与 VOCAB 必须同步')
})

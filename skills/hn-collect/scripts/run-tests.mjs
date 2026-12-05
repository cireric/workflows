#!/usr/bin/env node
// 沙箱里 node --test 会 spawn 子进程（EPERM），所以直接在单进程里 import 所有测试文件。
// 用法：node "<skill base directory>/scripts/run-tests.mjs"
import { readdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const dir = join(HERE, 'tests')
const files = (await readdir(dir)).filter((f) => f.endsWith('.test.mjs')).sort()
for (const f of files) await import(pathToFileURL(join(dir, f)).href)

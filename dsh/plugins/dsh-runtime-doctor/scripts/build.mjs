/**
 * Zero-dependency build for the JavaScript bundle.
 *
 * The plugin is plain ESM, so "build" means producing a self-contained
 * `lib/` tree with the same relative layout the source entry imports:
 *
 *   lib/index.js
 *   lib/index.d.ts
 *   lib/src/core/*.js
 *   lib/src/tools/*.js
 *
 * This keeps `dsh plugin add <path>` independent of `src/` and gives a
 * predictable package entry for tarball/GitHub installation later.
 */
import { cp, copyFile, mkdir, rm } from 'node:fs/promises'

await rm('lib', { recursive: true, force: true })
await mkdir('lib', { recursive: true })
await copyFile('index.js', 'lib/index.js')
await copyFile('index.d.ts', 'lib/index.d.ts')
await cp('src', 'lib/src', { recursive: true })
console.log('built lib/ (index.js, index.d.ts, src/core, src/tools)')

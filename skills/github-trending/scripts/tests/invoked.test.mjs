import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isInvokedDirectly } from '../lib/invoked.mjs';

test('入口判据：真实路径与目录链接路径都成立', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gh-trending-invoked-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const realDir = join(dir, 'real');
  await mkdir(realDir);
  const realFile = join(realDir, 'cli.mjs');
  await writeFile(realFile, '');

  const linkDir = join(dir, 'link');
  try {
    await symlink(realDir, linkDir, 'junction');
  } catch (err) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(err.code)) {
      t.skip(`本机不允许创建目录链接：${err.code}`);
      return;
    }
    throw err;
  }

  const realUrl = pathToFileURL(realFile).href;
  const linkUrl = pathToFileURL(join(linkDir, 'cli.mjs')).href;
  assert.equal(isInvokedDirectly(realUrl, join(realDir, 'cli.mjs')), true);
  assert.equal(isInvokedDirectly(realUrl, join(linkDir, 'cli.mjs')), true);
  assert.equal(isInvokedDirectly(linkUrl, join(linkDir, 'cli.mjs')), true);
  // 对照：旧判据在“Node 解析成真实路径”时会把链接调用判成 false，正是本次静默退出的原因。
  assert.equal(realUrl === linkUrl, false);
  assert.equal(isInvokedDirectly(realUrl, ''), false);
});

test('入口判据：路径解析失败要显式报错，不能退回静默 exit 0', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gh-trending-invoked-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const realFile = join(dir, 'cli.mjs');
  await writeFile(realFile, '');
  const realUrl = pathToFileURL(realFile).href;

  // argv1 指向不存在的路径：realpath 会 ENOENT。吞掉它就等于把「解析失败」
  // 说成「不是入口」，main() 不执行、进程 exit 0——正是本次要修的静默失败形态。
  assert.throws(() => isInvokedDirectly(realUrl, join(dir, 'missing.mjs')), /ENOENT/);
  assert.throws(() => isInvokedDirectly(pathToFileURL(join(dir, 'missing.mjs')).href, realFile), /ENOENT/);
});

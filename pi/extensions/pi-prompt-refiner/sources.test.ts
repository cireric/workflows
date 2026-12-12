import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { loadTextSource } from "./sources.ts";
import { MAX_SOURCE } from "./workflow.ts";

async function workspace(t: TestContext) {
  const parent = await mkdtemp(join(tmpdir(), "pi-refiner-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "work");
  await mkdir(root);
  return root;
}

test("UTF-8 sources use the real basename and normalize newlines", async t => {
  const root = await workspace(t);
  await writeFile(join(root, "信息.MD"), " 甲\r\n乙 ", "utf8");
  await symlink("信息.MD", join(root, "link.txt"));
  assert.deepEqual(await loadTextSource(root, "link.txt"), { name: "信息.MD", text: "甲\n乙" });
});

test("reject traversal, symlink escapes, disguised extensions and directories", async t => {
  const root = await workspace(t);
  await writeFile(join(root, "../outside.md"), "private");
  await symlink("../outside.md", join(root, "escape.md"));
  await writeFile(join(root, "config.bin"), "data");
  await symlink("config.bin", join(root, "config.md"));
  await mkdir(join(root, "folder.md"));
  for (const path of ["../outside.md", "escape.md", "config.md", "config.bin"]) {
    await assert.rejects(loadTextSource(root, path), /工作区/);
  }
  await assert.rejects(loadTextSource(root, "folder.md"), /普通文件/);
});

test("reject binary, invalid UTF-8, empty, oversized text and oversized files", async t => {
  const root = await workspace(t);
  const cases: [string | Buffer, RegExp][] = [
    [Buffer.from([0]), /普通文本/], [Buffer.from([255]), /UTF-8/], ["   ", /不能为空/],
    ["文".repeat(MAX_SOURCE + 1), /字符/], ["a".repeat(32_001), /32 KB/],
  ];
  for (const [data, pattern] of cases) {
    await writeFile(join(root, "data.txt"), data);
    await assert.rejects(loadTextSource(root, "data.txt"), pattern);
  }
});

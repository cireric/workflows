import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { saveTemplate, templatePath } from "./templates.ts";

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(import.meta.dirname, ".template-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return { cwd, agentDir: join(cwd, "agent") };
}
const form = { name: "review-code", description: '检查: "代码"', hint: "<file>", body: "检查 $1", project: false };

test("export quotes YAML, separates scopes and requires fresh overwrite consent", t => {
  const roots = fixture(t);
  const file = join(roots.agentDir, "prompts", "review-code.md");
  assert.equal(saveTemplate(roots, form), undefined);
  assert.equal(readFileSync(file, "utf8"), '---\ndescription: "检查: \\"代码\\""\nargument-hint: "<file>"\n---\n检查 $1');
  const changed = { ...form, body: "new" };
  const token = saveTemplate(roots, changed);
  assert.ok(token);
  assert.match(readFileSync(file, "utf8"), /检查 \$1$/);
  writeFileSync(file, "external change");
  const fresh = saveTemplate(roots, changed, token);
  assert.ok(fresh);
  assert.equal(readFileSync(file, "utf8"), "external change");
  assert.equal(saveTemplate(roots, changed, fresh), undefined);
  assert.match(readFileSync(file, "utf8"), /new$/);
  assert.deepEqual(readdirSync(join(roots.agentDir, "prompts")), ["review-code.md"]);
  saveTemplate(roots, { ...form, project: true, description: "", hint: "", body: "---\nx\n---" });
  assert.equal(readFileSync(join(roots.cwd, ".pi/prompts/review-code.md"), "utf8"), "---\n---\n---\nx\n---");
});

test("invalid input and symbolic links cannot redirect writes", t => {
  const roots = fixture(t);
  for (const name of ["", "../x", "a/b", "a.md", "a\nb"]) {
    assert.throws(() => saveTemplate(roots, { ...form, name }), /名称/);
  }
  assert.throws(() => saveTemplate(roots, { ...form, body: " " }), /正文/);
  symlinkSync(roots.cwd, join(roots.cwd, ".pi"));
  assert.throws(() => saveTemplate(roots, { ...form, project: true }), /目录/);
  mkdirSync(join(roots.agentDir, "prompts"), { recursive: true });
  symlinkSync(join(roots.cwd, "outside"), templatePath(roots, form));
  assert.throws(() => saveTemplate(roots, form), /普通文件/);
});

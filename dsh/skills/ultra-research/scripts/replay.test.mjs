import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareReplay } from "./prepare-replay.mjs";

const root = mkdtempSync(join(tmpdir(), "ultra-replay-"));
const source = join(root, "source");
mkdirSync(join(source, "waves"), { recursive: true });
writeFileSync(join(source, "brief.md"), "# Brief\n");
writeFileSync(join(source, "run.json"), JSON.stringify({ runId: "source", topic: "Test topic" }));

try {
  const result = prepareReplay(source, { outDir: join(root, "target") });
  assert.equal(result.profile, "person");
  assert.ok(existsSync(join(result.outDir, "brief.md")));
  assert.ok(existsSync(join(result.outDir, "archive")));
  const run = JSON.parse(readFileSync(join(result.outDir, "run.json"), "utf8"));
  assert.equal(run.reportFormat, "generic-v1");
  assert.equal(run.deliverable.profile, "person");
  assert.equal(run.replaySource, source);

  const table = prepareReplay(source, { outDir: join(root, "table"), profile: "table" });
  assert.ok(!existsSync(join(table.outDir, "archive")));
  assert.equal(JSON.parse(readFileSync(join(table.outDir, "run.json"), "utf8")).deliverable.profile, "table");

  assert.throws(() => prepareReplay(join(root, "missing"), { outDir: join(root, "x") }), /Source run must be a directory/);
  console.log("replay preparation regression scenarios passed");
} finally {
  rmSync(root, { recursive: true, force: true });
}

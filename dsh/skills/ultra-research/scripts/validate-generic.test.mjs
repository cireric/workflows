import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateGeneric } from "./validate-generic.mjs";

function fixture({ run = {}, report, graph, gaps = "gaps", files = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "ultra-generic-"));
  mkdirSync(join(root, "waves"));
  mkdirSync(join(root, "scratch"));
  writeFileSync(join(root, "brief.md"), "brief\n");
  writeFileSync(join(root, "report.md"), report ?? "# Report\n\n结论 [S1]\n\n## 来源\n\n- [S1] https://example.com/a\n");
  writeFileSync(join(root, "claim-graph.md"), graph ?? "| claim_id | statement | risk | status | sources | counter_search | note |\n|---|---|---|---|---|---|---|\n| C1 | claim | high | supported | S1 | q | note |\n");
  writeFileSync(join(root, "gaps.md"), gaps);
  writeFileSync(join(root, "run.json"), JSON.stringify({
    status: "pending_validation",
    reportFormat: "generic-v1",
    deliverable: { profile: "report" },
    failures: [],
    unclosedLeadIds: [],
    ...run,
  }));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(root, path.split("/").slice(0, -1).join("/")), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}

const roots = [];
try {
  roots.push(fixture());
  assert.deepEqual(validateGeneric(roots.at(-1)), []);

  roots.push(fixture({ report: "# Report\n\n结论 [S9]\n\n## 来源\n\n- [S1] https://example.com/a\n" }));
  assert.match(validateGeneric(roots.at(-1)).join("\n"), /Undefined source reference: S9/);

  roots.push(fixture({ run: { deliverable: { profile: "person", files: ["README.md", "profile.md"] } }, files: { "archive/README.md": "readme" } }));
  assert.match(validateGeneric(roots.at(-1)).join("\n"), /Missing or empty archive file: profile\.md/);

  roots.push(fixture({ run: { deliverable: { profile: "table", columns: ["name", "value"] } }, report: "# T\n\n| name | value |\n|---|---|\n| a | b [S1] |\n\n## 来源\n\n- [S1] https://example.com/a\n" }));
  assert.deepEqual(validateGeneric(roots.at(-1)), []);

  roots.push(fixture({ report: "# R\n\n结论 [S1]\n\n## 来源\n\n| 编号 | 来源 | 级别 | 用途 |\n|---|---|---|---|\n| S1 | Example https://example.com/a | A | x |\n" }));
  assert.deepEqual(validateGeneric(roots.at(-1)), []);

  roots.push(fixture({ run: { failures: [{ task: "harvest:a1", reason: "x" }] }, gaps: "no failure here" }));
  assert.match(validateGeneric(roots.at(-1)).join("\n"), /Failure not reported in gaps\.md: harvest:a1/);

  console.log("generic delivery regression scenarios passed");
} finally {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateGeneric } from "./validate-generic.mjs";

const cases = JSON.parse(readFileSync(new URL("../evals/cases.json", import.meta.url), "utf8"));
assert.equal(cases.length, 3, "Regression set must contain three cases");

const graph = "| claim_id | statement | risk | status | sources | counter_search | note |\n|---|---|---|---|---|---|---|\n| C1 | claim | high | supported | S1 | q | note |\n";
const roots = [];
try {
  for (const item of cases) {
    const root = mkdtempSync(join(tmpdir(), `ultra-regression-${item.id}-`));
    roots.push(root);
    mkdirSync(join(root, "waves"), { recursive: true });
    mkdirSync(join(root, "scratch"), { recursive: true });
    const report = item.profile === "table"
      ? `# ${item.title}\n\n| ${item.columns.join(" | ")} |\n|${item.columns.map(() => "---").join("|")}|\n| A | B | C | D [S1] |\n\n## 来源\n\n- [S1] https://example.com/a\n`
      : `# ${item.title}\n\n结论 [S1]\n\n## 来源\n\n- [S1] https://example.com/a\n`;
    writeFileSync(join(root, "brief.md"), "brief\n");
    writeFileSync(join(root, "report.md"), report);
    writeFileSync(join(root, "claim-graph.md"), graph);
    writeFileSync(join(root, "gaps.md"), "gaps\n");
    writeFileSync(join(root, "run.json"), JSON.stringify({
      status: "pending_validation",
      reportFormat: "generic-v1",
      deliverable: { profile: item.profile, title: item.title, files: item.files ?? [], columns: item.columns ?? [] },
      failures: [],
    unclosedLeadIds: [],
    }));
    if (item.profile === "person") {
      mkdirSync(join(root, "archive"), { recursive: true });
      for (const file of item.files) writeFileSync(join(root, "archive", file), `# ${file}\n`);
    }
    const errors = validateGeneric(root);
    assert.deepEqual(errors, [], `${item.id}: ${errors.join("; ")}`);
  }
  console.log("3-case delivery regression passed");
} finally {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
}

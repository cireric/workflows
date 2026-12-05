import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addRun, closeGap, initCoverage, listCoverage } from "./coverage.mjs";

const root = mkdtempSync(join(tmpdir(), "ultra-coverage-"));
const index = join(root, "_research", "index.json");
const makeRun = (id, body) => {
  const dir = join(root, id);
  mkdirSync(join(dir, "waves"), { recursive: true });
  writeFileSync(join(dir, "run.json"), JSON.stringify({
    runId: id,
    status: "pending_validation",
    agents: 3,
    elapsedMs: 1000,
    stopReason: "time_budget",
    leadCounts: { discovered: 3, closed: 1, pending: 2 },
    failures: [{ task: "harvest:a1", reason: "path mismatch" }],
    unclosedLeadIds: ["L2", "L3"],
    ...body,
  }));
  writeFileSync(join(dir, "report.md"), "# R\n\n[S1]: https://example.com/a\n[S2]: https://docs.example.com/b\n");
  return dir;
};

try {
  initCoverage(index, "test topic");
  const run1 = makeRun("run-1");
  addRun(index, run1);
  let state = listCoverage(index);
  assert.equal(state.counts.runs, 1);
  assert.equal(state.open.length, 3);
  assert.deepEqual(state.open.map(gap => gap.id), ["G1", "G2", "G3"]);
  assert.deepEqual(state.open.map(gap => gap.key), ["failure:harvest:a1", "lead:L2", "lead:L3"]);

  const run2 = makeRun("run-2", { unclosedLeadIds: ["L2", "L4"] });
  addRun(index, run2);
  state = listCoverage(index);
  assert.equal(state.counts.runs, 2);
  assert.equal(state.open.find(gap => gap.key === "failure:harvest:a1").id, "G1");
  assert.ok(state.open.some(gap => gap.key === "lead:L4" && gap.id === "G4"));

  closeGap(index, "G2", "checked manually");
  state = listCoverage(index);
  assert.ok(!state.open.some(gap => gap.id === "G2"));
  assert.equal(state.closed, 1);

  console.log("coverage ledger regression scenarios passed");
} finally {
  rmSync(root, { recursive: true, force: true });
}

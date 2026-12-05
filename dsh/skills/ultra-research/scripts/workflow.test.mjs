import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import { initRun } from "./init-run.mjs";
import { reviewHashes, validateDelivery } from "./validate-delivery.mjs";

const script = readFileSync(new URL("./run.workflow.js", import.meta.url), "utf8");
const lead = (question, angle = "scope") => ({
  question, why: "fixture", angle, priority: "high", source: "https://example.test/source",
});
const firstSix = Array.from({ length: 6 }, (_, index) => lead(`question ${index + 1}`));
const waveLeads = label => {
  if (label === "harvest:a1") return firstSix.slice(0, 3);
  if (label === "harvest:a2") return firstSix.slice(3);
  if (label === "wave1:L1") return [lead(" QUESTION 1! "), lead("new question")];
  return [];
};

async function simulate(overrides = {}, options = {}) {
  const calls = [];
  const prompts = new Map();
  let peak = 0;
  let active = 0;
  let now = 0;
  const result = await runInNewContext(`(async () => {${script}})()`, {
    args: { topic: "test", angles: ["one", "two", "three", "four"], outDir: "fixture", ...overrides },
    Date: class extends Date { static now() { return now; } },
    phase() {},
    parallel: tasks => Promise.all(tasks.map(task => task())),
    pipeline: (items, ...stages) => Promise.all(items.map(async (item, index) => {
      let value = item;
      for (const stage of stages) value = await stage(value, item, index);
      return value;
    })),
    async agent(prompt, { label, schema }) {
      assert.equal(schema.type, "object");
      calls.push(label);
      prompts.set(label, prompt);
      active += 1;
      peak = Math.max(peak, active);
      try {
        await new Promise(resolve => setTimeout(resolve, label === options.slow ? 40 : 1));
        if (label.startsWith("wave")) now += options.waveTime ?? 0;
        now += options.stageTimes?.[label] ?? 0;
        if (Object.hasOwn(options.results ?? {}, label)) return options.results[label];
        if (label === "reduce") return { ok: true, notes: "" };
        const [stage, id] = label.split(":");
        const file = stage === "cross-verify" ? "verified-claims.json"
          : stage.startsWith("wave") ? `wave-${stage.slice(4)}-${id}.md` : `${id}-${stage}.md`;
        return { ok: true, path: `fixture/waves/${file}`, notes: "", handled: options.handled?.(label) ?? [],
          leads: options.leads?.(label) ?? [] };
      } finally {
        active -= 1;
      }
    },
  });
  return { result, calls, peak, prompts };
}

const first = await simulate({}, { leads: waveLeads, slow: "harvest:a4" });
assert.equal(first.peak, 4);
assert.equal(first.result.waves, 2);
assert.equal(first.result.reportFormat, "generic-v1");
assert.equal(first.result.deliverable.profile, "report");
assert.equal(first.result.deliveryMode, "research");
assert.equal(first.result.budget.timeBudgetMs, 30 * 60_000);
assert.equal(first.result.report, "report.md");
assert.match(first.prompts.get("reduce"), /profile=report/);
assert.ok(first.result.handoffs.every(entry => entry.path.startsWith("waves/")));
assert.equal(first.result.requiredQuestions[0].question, "test");
assert.equal(first.result.stopReason, "queue_empty");
assert.equal(first.result.leadCounts.discovered, 7);
assert.equal(first.result.leadCounts.closed, 7);
assert.equal(first.calls.filter(label => label.startsWith("wave1:")).length, 6);
assert.equal(first.calls.filter(label => label.startsWith("wave2:")).length, 1);
assert.ok(first.result.agents <= 24);
const position = label => first.result.timeline.findIndex(row => row.label === label);
assert.ok(position("verify:a1:start") < position("harvest:a4:end"));
assert.ok(position("wave1:L5:start") > position("wave1:L4:end"));
assert.match(first.prompts.get("cross-verify"), /wave-2-L7\.md/);
const tolerant = await simulate({}, {
  results: { "harvest:a1": { ok: true, path: "waves/a1-harvest.md", notes: "", leads: [] } },
});
assert.ok(!tolerant.result.failures.some(failure => failure.task === "harvest:a1"));
assert.ok(tolerant.result.handoffs.some(entry => entry.task === "harvest:a1"));

const person = await simulate({ deliverable: { profile: "person" } });
assert.equal(person.result.reportFormat, "generic-v1");
assert.equal(person.result.deliverable.profile, "person");
assert.match(person.prompts.get("reduce"), /archive\/profile\.md/);
assert.match(person.prompts.get("reduce"), /archive\/timeline\.md/);

await assert.rejects(simulate({ deliverable: { profile: "table" } }), /requires deliverable\.columns/);
const table = await simulate({ deliverable: { profile: "table", columns: ["name", "value"] } });
assert.equal(table.result.deliverable.profile, "table");
assert.match(table.prompts.get("reduce"), /name \| value/);

const reader = await simulate({ deliverable: { profile: "reader" } });
assert.equal(reader.result.reportFormat, "reader-v4");

const decision = "何时用 Pi 的空分支审查？";
const practical = await simulate({ deliveryMode: "practice", readerDecision: decision });
assert.equal(practical.result.readerDecision, decision);
assert.match(practical.prompts.get("harvest:a1"), /前置条件、执行步骤、验收方式/);
assert.ok(practical.prompts.get("cross-verify").includes(decision));
assert.match(practical.prompts.get("reduce"), /<!-- practice: fit -->/);
assert.match(practical.prompts.get("reduce"), /先读交叉核验文件的 corrections/);
await assert.rejects(simulate({ deliveryMode: "practice" }), /requires a readerDecision/);

const exhausted = await simulate({ maxAgents: 14, concurrency: 2 }, {
  leads: label => label.startsWith("harvest") ? [lead(label), lead(label, "second scope")] : [],
});
assert.equal(exhausted.peak, 2);
assert.equal(exhausted.result.agents, 14);
assert.equal(exhausted.result.stopReason, "agent_budget");
assert.ok(exhausted.result.limitsReached.includes("agent_budget"));
assert.equal(exhausted.result.leadCounts.pending, 8);
assert.equal(exhausted.calls.at(-1), "reduce");
await assert.rejects(simulate({ budget: "small" }), /4 axes require maxAgents >= 14/);

const handled = await simulate({ angles: ["first"], maxWaves: 2 }, {
  leads: label => label === "harvest:a1" ? [lead("locally resolved"), { ...lead("deferred"), priority: "normal" }] : [],
  handled: label => label === "expand:a1" ? ["L1"] : [],
});
assert.equal(handled.result.waves, 0);
assert.equal(handled.result.stopReason, "no_eligible_leads");
assert.equal(handled.result.leadCounts.closed, 1);
assert.equal(handled.result.unclosedLeadIds.join(), "L2");

const stopped = await simulate({ timeBudgetMs: 2, concurrency: 2 }, { leads: waveLeads, waveTime: 1 });
assert.equal(stopped.result.stopReason, "time_budget");
assert.equal(stopped.result.waves, 1);
assert.equal(stopped.calls.filter(label => label.startsWith("wave1:")).length, 2);
assert.equal(stopped.result.leadCounts.pending, 5);
assert.equal(stopped.calls.at(-1), "reduce");

const timed = await simulate({ timeBudgetMs: 2, concurrency: 1 }, {
  leads: label => label.startsWith("harvest") ? [lead(label)] : [],
  stageTimes: { "harvest:a1": 2 },
});
assert.deepEqual(timed.calls, ["harvest:a1", "cross-verify", "reduce"]);
assert.equal(timed.result.collectionStatus, "partial");
assert.equal(timed.result.stopReason, "time_budget");
assert.ok(timed.result.timedOutTasks.includes("harvest:a2"));
assert.ok(timed.result.timedOutTasks.includes("expand:a1"));
assert.ok(timed.result.timedOutTasks.includes("verify:a1"));
assert.equal(timed.result.leadCounts.pending, 1);

const empty = await simulate({ angles: ["first", "second"] }, {
  results: { "harvest:a1": null, "harvest:a2": null },
});
assert.equal(empty.result.collectionStatus, "no_evidence");
assert.equal(empty.result.status, "pending_validation");
assert.ok(!empty.calls.includes("cross-verify"));

const failed = await simulate({ angles: ["name/x", "name x"], maxWaves: 1 }, {
  leads: label => label === "harvest:a2" ? [lead("investigate")] : [],
  results: { "harvest:a1": null, "expand:a2": { ok: true, path: "wrong", notes: "" },
    "wave1:L1": { ok: false, path: "", notes: "unavailable" }, "cross-verify": null, reduce: null },
});
assert.ok(!failed.calls.includes("verify:a1"));
assert.ok(failed.calls.includes("verify:a2"));
assert.equal(failed.result.verification, null);
assert.equal(failed.result.report, null);
assert.equal(failed.result.status, "reduce_failed");
assert.equal(failed.result.failures.length, 5);
assert.equal(failed.result.leadCounts.failed, 1);
assert.match(failed.prompts.get("reduce"), /wave1:L1/);
assert.doesNotMatch(failed.prompts.get("cross-verify"), /wrong/);

const core = await simulate({ angles: ["first", "core"], coreAxes: [2], maxWaves: 1, maxLeadsPerWave: 1 }, {
  leads: label => label.startsWith("harvest:") ? [lead(label)] : [],
  results: { "expand:a2": null },
});
assert.ok(core.calls.includes("wave1:L2"));
assert.ok(!core.calls.includes("wave1:L1"));

const projects = mkdtempSync(join(realpathSync(tmpdir()), "ultra-projects-"));
try {
  const project = join(projects, "project");
  const nested = join(project, "src", "feature");
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(project, ".git"), "gitdir: git-worktree");
  mkdirSync(join(projects, ".ultra-research"));
  const firstRun = initRun(nested);
  const secondRun = initRun(nested);
  assert.equal(dirname(firstRun.outDir), join(project, ".ultra-research"));
  assert.notEqual(firstRun.outDir, secondRun.outDir);
  assert.match(firstRun.runId, /^\d{8}-\d{6}-[a-zA-Z0-9]+$/);
  assert.equal(JSON.parse(readFileSync(join(firstRun.outDir, "run.json"), "utf8")).status, "initialized");
  mkdirSync(join(project, "src", ".ultra-research"));
  assert.equal(dirname(initRun(nested).outDir), join(project, "src", ".ultra-research"));
  const standalone = join(projects, "standalone");
  mkdirSync(join(standalone, "src"), { recursive: true });
  assert.equal(dirname(initRun(join(standalone, "src"), standalone).outDir), join(standalone, ".ultra-research"));
  assert.equal(dirname(initRun(join(standalone, "src")).outDir), join(standalone, ".ultra-research"));
} finally {
  assert.equal(dirname(realpathSync(projects)), realpathSync(tmpdir()));
  rmSync(projects, { recursive: true });
}

const fixture = mkdtempSync(join(tmpdir(), "ultra-research-"));
const written = new Set();
const put = (file, value) => {
  const path = join(fixture, file);
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
  written.add(path);
};
try {
  mkdirSync(join(fixture, "waves"));
  mkdirSync(join(fixture, "scratch"));
  const harvest = join(fixture, "waves/a1-harvest.md");
  const verification = join(fixture, "waves/verified-claims.json");
  put("brief.md", "# Research brief");
  put("waves/a1-harvest.md", "evidence");
  put("gaps.md", "L2");
  put("scratch/lead-ledger.json", [
    { id: "L1", status: "closed", result: harvest, origins: [{ parent: "harvest:a1", source: "example" }] },
    { id: "L2", status: "pending", origins: [{ parent: "harvest:a1", source: "example" }] },
  ]);
  put("run.json", {
    status: "pending_validation", handoffs: [{ path: harvest }, { path: verification }], failures: [],
    report: join(fixture, "report.md"), claimGraph: join(fixture, "claim-graph.md"),
    gaps: join(fixture, "gaps.md"), leadLedger: join(fixture, "scratch/lead-ledger.json"),
    verification, leadCounts: { discovered: 2 }, unclosedLeadIds: ["L2"],
  });
  const report = `## 摘要 <!-- Summary -->
- [C1] Verified wording [S1]
## 发现 <!-- Findings -->
- [C1] Verified wording [S1]
## 矛盾 <!-- Disagreements -->
## 缺口 <!-- Gaps -->
## 来源 <!-- Sources -->
- [S1] https://example.test/original
## 方法 <!-- Method -->
`;
  const graph = `| claim_id | statement | risk | status | sources | counter_search | note |
|---|---|---|---|---|---|---|
| C1 | Verified wording | high | supported | [S1] | Checked original | Authoritative v1 |
`;
  const claim = {
    id: "C1", statement: "Verified wording", status: "supported",
    counterSearch: "Checked original", handoffs: [harvest], singleSourceReason: "Authoritative v1",
    sources: [{ url: "https://example.test/original", anchor: "section 3", observedAt: "2026-11-13",
      validAt: "", group: "origin", role: "supporting" }],
  };
  put("report.md", report);
  put("claim-graph.md", graph);
  put("waves/verified-claims.json", { claims: [claim], missing: [] });
  assert.deepEqual(validateDelivery(fixture), []);
  put("report.md", report.replace("Verified wording", "Unverified wording"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Report wording differs")));
  put("report.md", report.replace("## 矛盾", "## Unmarked\nAn uncited assertion.\n## 矛盾"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Unmarked report section")));
  put("report.md", report);
  put("gaps.md", "L20");
  assert.ok(validateDelivery(fixture).some(error => error.includes("Unclosed lead not reported in gaps.md: L2")));
  put("gaps.md", "L2");
  claim.singleSourceReason = "";
  claim.sources.push({ ...claim.sources[0], url: "https://mirror.test/copy" });
  put("waves/verified-claims.json", { claims: [claim], missing: [] });
  assert.ok(validateDelivery(fixture).some(error => error.includes("Independent support")));
  put("waves/verified-claims.json", { claims: [], missing: [harvest] });
  const errors = validateDelivery(fixture);
  assert.ok(errors.some(error => error.includes("lacks matching verification")));
  assert.ok(errors.some(error => error.includes("Verification gap absent")));
  unlinkSync(harvest);
  written.delete(harvest);
  assert.ok(validateDelivery(fixture).some(error => error.includes("Missing handoff not reported")));
  put("waves/a1-harvest.md", "evidence");

  const run = JSON.parse(readFileSync(join(fixture, "run.json"), "utf8"));
  put("run.json", { ...run, reportFormat: "reader-v1" });
  const readerReport = `## 结论 <!-- Summary -->
The survey collected 1,250 responses. [Survey results][S1]
<!-- claims: C1 -->

## 样本覆盖 <!-- Findings -->

### How large was the sample?

The reported sample contained 1250 responses.
[Survey results][S1]
<!-- claims: C1 -->

## 矛盾 <!-- Disagreements -->
## 缺口 <!-- Gaps -->
## 来源 <!-- Sources -->
- [2026 Survey results][S1]

[S1]: https://example.test/original
## 方法 <!-- Method -->
`;
  claim.statement = "The survey received 1250 responses";
  claim.sources.length = 1;
  claim.singleSourceReason = "Original survey report";
  put("claim-graph.md", graph.replace("Verified wording", claim.statement));
  put("waves/verified-claims.json", { claims: [claim], missing: [] });
  put("report.md", readerReport);
  assert.deepEqual(validateDelivery(fixture), []);
  put("report.md", readerReport.replace("1,250", "1,520"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Number is absent")));
  put("report.md", readerReport.replace("<!-- claims: C1 -->", ""));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Paragraph has no claim marker")));
  put("report.md", readerReport.replace("[Survey results][S1]", "[Survey results][S9]"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Missing or unknown citation")));
  put("report.md", readerReport.replace("claims: C1", "claims: C7"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Report asserts an unsupported claim")));
  put("report.md", readerReport);
  claim.sources.push({ ...claim.sources[0], url: "https://mirror.test/copy", role: "contradicting" });
  put("waves/verified-claims.json", { claims: [claim], missing: [] });
  assert.ok(validateDelivery(fixture).some(error => error.includes("Contradicting evidence has no resolution")));
  put("waves/verified-claims.json", { claims: [], missing: [] });
  put("claim-graph.md", graph.split("\n").slice(0, 2).join("\n"));
  put("report.md", readerReport.replace(/(?<=<!-- Summary -->\n)[\s\S]*?(?=## 矛盾)/,
    "现有材料不足以回答这个问题。\n<!-- no_supported_claims -->\n\n## 发现 <!-- Findings -->\n"));
  assert.deepEqual(validateDelivery(fixture), []);

  put("run.json", { ...run, reportFormat: "reader-v2", requiredQuestions: [{ id: "Q1", question: "How large?" }] });
  claim.sources.length = 1;
  claim.sources[0].accessedUrl = claim.sources[0].url;
  claim.sources[0].accessMethod = "direct";
  put("waves/verified-claims.json", { claims: [claim], missing: [] });
  put("claim-graph.md", graph.replace("Verified wording", claim.statement));
  const finalReport = readerReport.replace("<!-- claims: C1 -->", "<!-- claims: C1 -->\n<!-- coverage: Q1 answered -->");
  put("report.md", finalReport);
  assert.deepEqual(validateDelivery(fixture), []);
  const review = {
    verdict: "pass", issues: [], questions: { Q1: "answered" },
    checkedClaims: { C1: "Original survey results, sample size." },
    reportSha256: createHash("sha256").update(finalReport).digest("hex"),
  };
  put("scratch/editorial-review.json", review);
  assert.deepEqual(validateDelivery(fixture, { requireReview: true }), []);
  put("report.md", finalReport.replace("collected", "excluded"));
  assert.ok(validateDelivery(fixture, { requireReview: true }).includes("Editorial review is stale for this report"));
  put("report.md", finalReport.replace("## 缺口", "New unsupported claim: 9999.\n\n## 缺口"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Paragraph has no claim marker in Disagreements")));
  put("report.md", finalReport.replace("How large was the sample?", "How large was the 9999 sample?"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Numeric subheading")));
  put("report.md", finalReport.replace("<!-- coverage: Q1 answered -->", ""));
  assert.ok(validateDelivery(fixture).some(error => error.includes("one answer status")));
  put("report.md", finalReport);
  put("waves/verified-claims.json", { claims: [claim, {
    ...claim, id: "C2", status: "refuted", handoffs: [join(fixture, "waves/unregistered.md")],
  }], missing: [] });
  assert.ok(validateDelivery(fixture).includes("Unavailable claim handoff for C2"));
  put("waves/verified-claims.json", { claims: [], missing: [] });
  put("claim-graph.md", graph.replace("Verified wording", claim.statement).replace("| high |", "| normal |"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("lacks matching verification")));

  put("run.json", { ...run, reportFormat: "reader-v3", requiredQuestions: [{ id: "Q1", question: "What happened?" }] });
  claim.statement = "董事会接受辞任，收盘跌幅 2.5%，盘中跌幅 8.0%。";
  put("claim-graph.md", graph.replace("Verified wording", claim.statement));
  put("waves/verified-claims.json", { claims: [claim], missing: [] });
  const excerpt = claim.statement;
  const snapshotPath = "scratch/original.txt";
  put(snapshotPath, excerpt);
  const hashOf = value => createHash("sha256").update(value).digest("hex");
  const common = { claimId: "C1", sourceId: "S1", excerpt, anchor: "paragraph 1",
    accessedUrl: claim.sources[0].url, observedAt: "2026-11-13", accessMethod: "direct" };
  const facts = [
    { ...common, id: "F1", kind: "value", label: "收盘跌幅 ", value: "2.5", unit: "%",
      scope: "close", denominator: "previous close", sourceValue: "2.5", sourceUnit: "%",
      snapshot: { path: snapshotPath, sha256: hashOf(excerpt) } },
    { ...common, id: "F2", kind: "value", label: "盘中跌幅 ", value: "8.0", unit: "%",
      scope: "intraday", denominator: "previous close", sourceValue: "8.0", sourceUnit: "%" },
    { ...common, id: "F3", kind: "quote", quote: "接受辞任" },
  ];
  put("scratch/key-evidence.json", facts);
  const summary = "董事会<!-- fact: F3 -->接受辞任<!-- /fact -->。";
  const finding = "当日<!-- fact: F1 -->收盘跌幅 2.5%<!-- /fact -->，<!-- fact: F2 -->盘中跌幅 8.0%<!-- /fact -->。";
  const currentReport = finalReport
    .replace("The survey collected 1,250 responses.", "<!-- review: R1 -->" + summary + "<!-- /review -->")
    .replace("The reported sample contained 1250 responses.", "<!-- review: R2 -->" + finding + "<!-- /review -->");
  put("report.md", currentReport);
  const audit = {
    verdict: "pass", issues: [], questions: { Q1: "answered" },
    reportSha256: hashOf(currentReport), keyEvidenceSha256: hashOf(JSON.stringify(facts)),
    sentences: [
      { id: "R1", sentence: "董事会接受辞任。", claimIds: ["C1"], evidenceIds: ["F3"], verdict: "supported",
        reason: "公告记载董事会接受辞任。", excerpts: [{ sourceId: "S1", anchor: common.anchor, excerpt, role: "supporting" }] },
      { id: "R2", sentence: "当日收盘跌幅 2.5%，盘中跌幅 8.0%。", claimIds: ["C1"], evidenceIds: ["F1", "F2"], verdict: "supported",
        reason: "两个数字按交易时点各自对应原文。", excerpts: [{ sourceId: "S1", anchor: common.anchor, excerpt, role: "supporting" }] },
    ],
  };
  put("scratch/editorial-review.json", audit);
  assert.deepEqual(validateDelivery(fixture, { requireReview: true }), []);

  const portableRun = {
    ...run, reportFormat: "reader-v4", collectionStatus: "collected", timedOutTasks: [],
    requiredQuestions: [{ id: "Q1", question: "What happened?" }],
    report: "report.md", claimGraph: "claim-graph.md", gaps: "gaps.md",
    leadLedger: "scratch/lead-ledger.json", verification: "waves/verified-claims.json",
    handoffs: [{ task: "harvest:a1", path: "waves/a1-harvest.md" },
      { task: "cross-verify", path: "waves/verified-claims.json" }],
  };
  put("run.json", portableRun);
  const portableClaim = { ...claim, handoffs: ["waves/a1-harvest.md"] };
  put("waves/verified-claims.json", { claims: [portableClaim], missing: [] });
  const ledger = JSON.parse(readFileSync(join(fixture, "scratch/lead-ledger.json"), "utf8"));
  ledger[0].result = "waves/a1-harvest.md";
  put("scratch/lead-ledger.json", ledger);
  const v4Audit = { ...audit, ...reviewHashes(fixture) };
  put("scratch/editorial-review.json", v4Audit);
  assert.deepEqual(validateDelivery(fixture, { requireReview: true }), []);
  put("run.json", { ...portableRun, status: "validated" });
  assert.deepEqual(validateDelivery(fixture), []);
  put("brief.md", "");
  assert.ok(validateDelivery(fixture, { requireReview: true }).includes("Research brief is empty"));
  put("brief.md", "# Changed research brief");
  assert.ok(validateDelivery(fixture).includes("Editorial review is stale for this research input"));
  put("brief.md", "# Research brief");
  put("waves/verified-claims.json", { claims: [{
    ...portableClaim, sources: [{ ...portableClaim.sources[0], anchor: "a changed anchor" }],
  }], missing: [] });
  assert.ok(validateDelivery(fixture).includes("Editorial review is stale for this research input"));
  put("waves/verified-claims.json", { claims: [portableClaim], missing: [] });
  const relocated = mkdtempSync(join(realpathSync(tmpdir()), "ultra-relocated-"));
  try {
    cpSync(fixture, relocated, { recursive: true });
    assert.deepEqual(validateDelivery(relocated, { requireReview: true }), []);
  } finally {
    assert.equal(dirname(realpathSync(relocated)), realpathSync(tmpdir()));
    rmSync(relocated, { recursive: true });
  }
  put("run.json", { ...portableRun, collectionStatus: "no_evidence" });
  assert.ok(validateDelivery(fixture).includes("Run without collected evidence cannot report supported claims"));
  put("run.json", { ...portableRun, timedOutTasks: ["verify:a1"] });
  assert.ok(validateDelivery(fixture).includes("Deadline skip not reported in gaps.md: verify:a1"));
  put("run.json", { ...run, reportFormat: "reader-v3", requiredQuestions: [{ id: "Q1", question: "What happened?" }] });
  put("waves/verified-claims.json", { claims: [claim], missing: [] });
  ledger[0].result = harvest;
  put("scratch/lead-ledger.json", ledger);
  put("scratch/editorial-review.json", audit);
  put("report.md", currentReport.replace("收盘跌幅 2.5%", "收盘跌幅 8.0%").replace("盘中跌幅 8.0%", "盘中跌幅 2.5%"));
  assert.ok(validateDelivery(fixture).includes("Key evidence text differs from its bound value or quote: F1"));
  put("report.md", currentReport.replace("收盘跌幅 2.5%", "收盘跌幅 2.5‰"));
  assert.ok(validateDelivery(fixture).includes("Key evidence text differs from its bound value or quote: F1"));
  put("report.md", currentReport.replace("接受辞任", "罢免"));
  assert.ok(validateDelivery(fixture, { requireReview: true }).includes("Sentence review text differs from final report: R1"));
  assert.ok(validateDelivery(fixture).includes("Key evidence text differs from its bound value or quote: F3"));
  const semanticChange = currentReport.replace("董事会<!-- fact:", "股东<!-- fact:");
  put("report.md", semanticChange);
  audit.reportSha256 = hashOf(semanticChange);
  put("scratch/editorial-review.json", audit);
  assert.ok(validateDelivery(fixture, { requireReview: true }).includes("Sentence review text differs from final report: R1"));
  put("report.md", currentReport);
  audit.reportSha256 = hashOf(currentReport);
  audit.sentences[0].verdict = "overstated";
  audit.sentences[0].fragment = "接受辞任";
  audit.sentences[0].reason = "复核者标记了待修正的断言";
  put("scratch/editorial-review.json", audit);
  assert.ok(validateDelivery(fixture, { requireReview: true }).includes("Unresolved sentence review: R1"));
  audit.sentences[0].verdict = "supported";
  put("scratch/editorial-review.json", audit);
  put(snapshotPath, "modified snapshot");
  assert.ok(validateDelivery(fixture).includes("Invalid evidence snapshot: F1"));
  put(snapshotPath, excerpt);

  put("claim-graph.md", graph.replace("Verified wording", claim.statement) +
    "| C2 | 调查是否受政治压力尚无法确认。 | high | unresolved | [S1] | — | 预算到顶 |\n");
  const withGap = currentReport.replace("## 来源", "<!-- review: R3 -->调查是否受政治压力尚无法确认。<!-- /review --> [公告][S1]\n<!-- claims: C2 -->\n\n## 来源");
  put("report.md", withGap);
  audit.reportSha256 = hashOf(withGap);
  audit.sentences.push({ id: "R3", sentence: "调查是否受政治压力尚无法确认。", claimIds: ["C2"],
    evidenceIds: [], verdict: "unconfirmed", unconfirmedReason: "budget_exhausted",
    reason: "没有预算查阅能裁决动机的其他证据。", excerpts: [] });
  put("scratch/editorial-review.json", audit);
  assert.deepEqual(validateDelivery(fixture, { requireReview: true }), []);

  const practiceStatement = "审查扩展可从会话空分支发起审查。";
  const newCount = "agent-stuff 有 19 个扩展和 18 个 skills。";
  const staleCount = "agent-stuff 22 扩展 + 15 skills";
  const practiceRun = { ...portableRun, deliveryMode: "practice", readerDecision: decision,
    requiredQuestions: [{ id: "Q1", question: decision }] };
  put("run.json", practiceRun);
  ledger[0].result = "waves/a1-harvest.md";
  put("scratch/lead-ledger.json", ledger);
  put("scratch/key-evidence.json", []);
  put("claim-graph.md", [
    ...graph.split("\n").slice(0, 2),
    `| C1 | ${practiceStatement} | high | supported | [S1] | Checked original | Fixed version |`,
    `| C2 | ${newCount} | high | supported | [S1] | Checked original | Fixed version |`,
  ].join("\n"));
  const verifiedPractice = { ...portableClaim, statement: practiceStatement };
  const verifiedCount = { ...portableClaim, id: "C2", statement: newCount };
  const adjudicated = { claims: [verifiedPractice, verifiedCount], missing: [],
    corrections: [{ claimId: "C2", supersededText: staleCount }] };
  put("waves/verified-claims.json", adjudicated);
  const context = `<!-- review: R1 -->${practiceStatement}<!-- /review --> [扩展源码][S1]`;
  const practiceOpening = [
    "### 在独立会话分支审查改动",
    "- **适用条件** 已安装对应审查扩展。 <!-- practice: fit -->",
    `- **第一步** ${context} 选择空分支。 <!-- practice: step -->`,
    "- **验收** 返回原分支后确认摘要保留复验方式。 <!-- practice: check -->",
    "<!-- claims: C1 -->",
    "<!-- coverage: Q1 answered -->",
  ].join("\n");
  const practiceReport = [
    "# Pi 高手怎么审查改动", "## 结论 <!-- Summary -->", practiceOpening, "",
    "## 发现 <!-- Findings -->", `<!-- review: R2 -->${newCount}<!-- /review --> [固定版本][S1]`, "<!-- claims: C2 -->", "",
    "## 分歧 <!-- Disagreements -->", "## 缺口 <!-- Gaps -->", "## 来源 <!-- Sources -->",
    "- [固定版本][S1]", "", "[S1]: https://example.test/original", "## 方法 <!-- Method -->",
  ].join("\n");
  put("report.md", practiceReport);
  assert.deepEqual(validateDelivery(fixture), []);
  put("scratch/editorial-review.json", {
    ...reviewHashes(fixture), verdict: "pass", issues: [], questions: { Q1: "answered" },
    sentences: [practiceStatement, newCount].map((sentence, index) => ({
      id: `R${index + 1}`, sentence, verdict: "supported", claimIds: [`C${index + 1}`], evidenceIds: [],
      reason: "Checked the pinned snapshot.",
      excerpts: [{ sourceId: "S1", anchor: "pinned tree", role: "supporting", excerpt: sentence }],
    })),
  });
  assert.deepEqual(validateDelivery(fixture, { requireReview: true }), []);
  put("report.md", practiceReport.replace(" <!-- practice: check -->", ""));
  assert.ok(validateDelivery(fixture).some(error => error.includes("three list items in order")));
  put("report.md", practiceReport.replace(practiceOpening,
    `${context.replace("R1", "R3")}\n<!-- claims: C1 -->\n\n${practiceOpening}`));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Practices must lead")));
  put("report.md", practiceReport.replace(newCount, "agent-stuff **22** 扩展 + 15 skills"));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Superseded statement still appears in conclusions (C2)")));
  put("report.md", practiceReport.replace("Pi 高手怎么审查改动", staleCount));
  assert.ok(validateDelivery(fixture).some(error => error.includes("Superseded statement still appears in conclusions (C2)")));
  put("report.md", practiceReport.replace(practiceOpening,
    `${context}。执行环境未知，适用性未决。\n<!-- claims: C1 -->\n<!-- coverage: Q1 partial -->\n<!-- no_supported_practices -->`));
  assert.deepEqual(validateDelivery(fixture), []);
  put("run.json", { ...practiceRun, deliveryMode: "research" });
  assert.ok(validateDelivery(fixture).some(error => error.includes("Paragraph has no claim marker")));
  put("report.md", practiceReport.replace(practiceOpening, `${context}\n<!-- claims: C1 -->\n<!-- coverage: Q1 answered -->`));
  assert.deepEqual(validateDelivery(fixture), []);
  put("waves/verified-claims.json", { ...adjudicated, corrections: [{ claimId: "C3", supersededText: staleCount }] });
  assert.ok(validateDelivery(fixture).some(error => error.includes("adjudicated claim")));
} finally {
  for (const path of written) unlinkSync(path);
  rmdirSync(join(fixture, "waves"));
  rmdirSync(join(fixture, "scratch"));
  rmdirSync(fixture);
}
console.log("Workflow and delivery regression scenarios passed.");

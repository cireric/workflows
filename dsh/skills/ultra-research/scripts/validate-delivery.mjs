import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { checkKeyEvidence, checkSentenceReview, factIds, reviewIds, unmarkedReportText } from "./check-evidence.mjs";

const sections = ["Summary", "Findings", "Disagreements", "Gaps", "Sources", "Method"];
const statuses = ["supported", "partial", "refuted", "unresolved"];
const ids = (value, prefix) => [...value.matchAll(new RegExp(`\\[(${prefix}\\d+)\\]`, "g"))].map(match => match[1]);
const nonempty = value => typeof value === "string" && value.trim() !== "";
const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const url = value => typeof value === "string" && /^https?:\/\/\S+$/.test(value);
const read = path => readFileSync(path, "utf8").replace(/^\uFEFF/, "");
const isFile = path => statSync(path, { throwIfNoEntry: false })?.isFile() === true;
const readerFormats = ["reader-v1", "reader-v2", "reader-v3", "reader-v4"];
const citation = /\[([^\]\n]+)\]\[(S\d+)\]/g;
const numbers = text => [...text.normalize("NFKC").replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1")
  .matchAll(/\d+(?:\.\d+)?/g)].map(match => match[0]);
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const practiceField = /^-\s+(.+?)\s+<!-- practice: (fit|step|check) -->$/;
const noSupportedPractices = "<!-- no_supported_practices -->";
const claimText = value => unmarkedReportText(value).replace(citation, "$1").replace(/\*\*/g, "")
  .normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

export function reviewHashes(directory) {
  const root = resolve(directory);
  const realRoot = realpathSync(root);
  const run = JSON.parse(read(resolve(root, "run.json")));
  if (run.reportFormat !== "reader-v4") throw new Error("Review input hashes require reader-v4");
  const hashFile = (name, optional = false) => {
    const path = resolve(root, name);
    if (!path.startsWith(root + sep)) throw new Error("Review input outside the run: " + name);
    if (optional && !isFile(path)) return null;
    if (!realpathSync(path).startsWith(realRoot + sep)) throw new Error("Review input outside the run: " + name);
    return sha256(readFileSync(path));
  };
  const reportSha256 = hashFile(resolve(root, "report.md"));
  const keyEvidenceSha256 = hashFile(resolve(root, "scratch/key-evidence.json"));
  const inputs = {
    reportSha256,
    keyEvidenceSha256,
    requiredQuestions: run.requiredQuestions,
    deliveryMode: run.deliveryMode,
    readerDecision: run.readerDecision,
    collectionStatus: run.collectionStatus,
    failures: run.failures,
    timedOutTasks: run.timedOutTasks,
    verification: run.verification,
    documents: ["brief.md", "claim-graph.md", "gaps.md", "scratch/lead-ledger.json"]
      .map(file => hashFile(resolve(root, file))),
    handoffs: run.handoffs.map(({ task, path }) => [task, path, hashFile(path, true)]),
  };
  return { reportSha256, keyEvidenceSha256, reviewInputsSha256: sha256(JSON.stringify(inputs)) };
}

function checkReaderParagraphs(lines, section, claims, sources, verified, check, strict, bindings, practiceSummary = false) {
  let paragraph = [];
  let practiceCount = 0;
  let precededByContext = false;
  let headingAvailable = false;
  let declaredNoPractices = 0;
  for (const line of [...lines, ""]) {
    if (strict && /^<!-- coverage: Q\d+ (answered|partial|unresolved) -->$/.test(line)) continue;
    if (practiceSummary && line === noSupportedPractices) {
      declaredNoPractices += 1;
      continue;
    }
    const marker = line.match(/^<!-- claims: (C\d+(?: C\d+)*) -->$/);
    if (marker) {
      const text = paragraph.join(" ");
      const refs = [...text.matchAll(citation)].map(match => match[2]);
      const claimIds = marker[1].split(" ");
      const paragraphClaims = claimIds.map(id => claims.get(id));
      if (practiceSummary && paragraph.some(item => item.includes("<!-- practice:"))) {
        const fields = paragraph.map(item => item.match(practiceField));
        check(fields.length === 3 && ["fit", "step", "check"].every((field, index) =>
          fields[index]?.[2] === field && nonempty(fields[index][1])),
        "Each practice needs three list items in order: fit, step, check");
        check(headingAvailable && !precededByContext, "Practices must lead the summary and each have its own heading");
        check(claimIds.some(id => verified.get(id)?.status === "supported"),
          "Practice lacks a supported cross-verified claim: " + claimIds.join(" "));
        practiceCount += 1;
      } else if (practiceSummary) {
        precededByContext = true;
      }
      headingAvailable = false;
      paragraph = [];
      if (bindings) {
        const requiredClaims = claimIds.filter(id => section === "Summary" || claims.get(id)?.risk === "high" || verified.has(id));
        const sentenceIds = reviewIds(text);
        check(!requiredClaims.length || sentenceIds.length > 0, `Missing sentence review marker in ${section}: ${line}`);
        const binding = { section, ids: sentenceIds, claims: requiredClaims, allowedClaims: claimIds };
        for (const id of sentenceIds) bindings.sentences.set(id, binding);
        for (const id of factIds(text)) {
          const entry = bindings.evidence.get(id);
          check(entry && claimIds.includes(entry.claimId) && refs.includes(entry.sourceId),
            `Key evidence lacks a matching paragraph claim or citation: ${id}`);
        }
      }
      check(text && new Set(claimIds).size === claimIds.length, `Invalid claim marker in ${section}: ${line}`);
      check(refs.length && refs.every(id => sources.has(id)), `Missing or unknown citation in ${section}: ${line}`);
      check(!/\[C\d+\]/.test(text), `Visible claim ID in ${section}: ${line}`);
      const allowedRefs = new Set(paragraphClaims.flatMap(claim => claim?.sourceIds ?? []));
      check(refs.every(ref => allowedRefs.has(ref)), `Citation is outside the marked claims in ${section}: ${line}`);
      for (const [index, claim] of paragraphClaims.entries()) {
        const id = claimIds[index];
        const contextual = strict && ["Disagreements", "Gaps"].includes(section);
        if (!check(claim && (contextual || claim.status === "supported"), `Report asserts an unsupported claim: ${id}`)) continue;
        const verdict = verified.get(id);
        const support = verdict?.sources.filter(source => contextual || source.role === "supporting");
        check(claim.sourceIds.some(ref => refs.includes(ref) &&
          (!support || support.some(source => source.url === sources.get(ref) ||
            (strict && source.accessedUrl === sources.get(ref))))),
        `Paragraph lacks a supporting citation for ${id}`);
      }
      const allowedNumbers = new Set(paragraphClaims.flatMap(claim => numbers(claim?.statement ?? "")));
      if (bindings) {
        for (const id of factIds(text)) {
          const entry = bindings.evidence.get(id);
          if (entry?.kind === "value" && entry.derivation) numbers(entry.value).forEach(number => allowedNumbers.add(number));
        }
      }
      const prose = (bindings ? unmarkedReportText(text) : text).replace(citation, "");
      check(numbers(prose).every(number => allowedNumbers.has(number)),
        `Number is absent from the marked claims in ${section}: ${line}`);
    } else if (!line || /^###\s/.test(line)) {
      if (line) {
        headingAvailable = true;
        if (strict) check(!numbers(bindings ? unmarkedReportText(line) : line).length, `Numeric subheading in ${section}: ${line}`);
      }
      check(!paragraph.length, `Paragraph has no claim marker in ${section}: ${paragraph.join(" ")}`);
      paragraph = [];
    } else {
      paragraph.push(line);
    }
  }
  if (practiceSummary) {
    check((practiceCount >= 1 && practiceCount <= 5 && declaredNoPractices === 0) ||
      (practiceCount === 0 && declaredNoPractices === 1),
    "Practice summary needs one to five practices or one explicit no-supported-practices marker");
  }
}

export function validateDelivery(directory, { requireReview = false } = {}) {
  const root = resolve(directory);
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
    return condition;
  };
  const allowed = new Set(["brief.md", "waves", "scratch", "report.md", "claim-graph.md", "gaps.md", "run.json"]);
  for (const entry of readdirSync(root)) check(allowed.has(entry), `Unexpected run entry: ${entry}`);
  const run = JSON.parse(read(resolve(root, "run.json")));
  if (typeof run.reportFormat === "string" && run.reportFormat.startsWith("generic-")) {
    throw new Error("Generic delivery: use validate-generic.mjs");
  }
  check(run.reportFormat === undefined || readerFormats.includes(run.reportFormat), "Unknown report format");
  const reader = readerFormats.includes(run.reportFormat);
  const boundReview = run.reportFormat === "reader-v4";
  const deliveryContract = boundReview && run.deliveryMode !== undefined;
  const artifactPath = boundReview ? path => resolve(root, path) : resolve;
  const keyEvidenceFormat = run.reportFormat === "reader-v3" || boundReview;
  const strict = run.reportFormat === "reader-v2" || keyEvidenceFormat;
  if (requireReview) check(strict, "Editorial review requires reader-v2 or newer");
  const report = read(resolve(root, "report.md"));
  const graph = read(resolve(root, "claim-graph.md"));
  const gaps = read(resolve(root, "gaps.md"));
  check(isFile(resolve(root, "brief.md")), "Research brief is missing");
  const ledger = JSON.parse(read(resolve(root, "scratch/lead-ledger.json")));
  check(run.status === "pending_validation" || run.status === "validated", "Workflow did not report a completed reduction");
  if (boundReview) {
    check(nonempty(read(resolve(root, "brief.md"))), "Research brief is empty");
    check(Array.isArray(run.requiredQuestions) && run.requiredQuestions.length > 0 &&
      run.requiredQuestions.every((question, index) => question?.id === `Q${index + 1}` && nonempty(question.question)),
    "Workflow must record its required questions");
    check(["collected", "partial", "no_evidence"].includes(run.collectionStatus), "Missing or invalid collection status");
    check(Array.isArray(run.timedOutTasks) && run.timedOutTasks.every(nonempty), "Missing or invalid deadline skips");
  }
  if (deliveryContract) {
    check(["research", "practice"].includes(run.deliveryMode), "Invalid delivery mode");
    if (run.deliveryMode === "practice") check(nonempty(run.readerDecision), "Practice delivery must record the reader decision");
  }
  for (const [field, file] of Object.entries({
    report: "report.md", claimGraph: "claim-graph.md", gaps: "gaps.md", leadLedger: "scratch/lead-ledger.json",
  })) {
    check(typeof run[field] === "string" && artifactPath(run[field]) === resolve(root, file),
      `Invalid workflow result path: ${field}`);
  }
  const handoffs = new Set();
  const missing = new Set();
  for (const { path } of run.handoffs) {
    const absolute = artifactPath(path);
    if (!check(absolute.startsWith(resolve(root, "waves") + sep),
      `Handoff outside waves/: ${path}`)) continue;
    check(!handoffs.has(absolute), `Duplicate handoff: ${path}`);
    handoffs.add(absolute);
    if (!isFile(absolute)) {
      missing.add(absolute);
      check(gaps.includes(path), `Missing handoff not reported in gaps.md: ${path}`);
    }
  }
  const mentioned = token => gaps.split(token).some((prefix, index, parts) =>
    index < parts.length - 1 && !/[\w-]$/.test(prefix) && !/^[\w-]/.test(parts[index + 1]));
  for (const failure of run.failures) {
    check(mentioned(failure.task), `Failure not reported in gaps.md: ${failure.task}`);
  }
  for (const task of boundReview && Array.isArray(run.timedOutTasks) ? run.timedOutTasks : []) {
    check(mentioned(task), `Deadline skip not reported in gaps.md: ${task}`);
  }

  const leadIds = new Set();
  const unclosed = new Set();
  for (const lead of ledger) {
    check(/^L\d+$/.test(lead.id) && !leadIds.has(lead.id), `Invalid or duplicate lead ID: ${lead.id}`);
    leadIds.add(lead.id);
    check(["pending", "closed", "failed"].includes(lead.status), `Invalid status for ${lead.id}`);
    check(Array.isArray(lead.origins) && lead.origins.length > 0, `Missing origins for ${lead.id}`);
    if (lead.status === "closed") {
      const file = artifactPath(lead.result || "");
      check(handoffs.has(file), `Unregistered result for ${lead.id}`);
      if (missing.has(file)) check(mentioned(lead.id), `Missing result not reported for ${lead.id}`);
    } else {
      unclosed.add(lead.id);
      check(mentioned(lead.id), `Unclosed lead not reported in gaps.md: ${lead.id}`);
    }
  }
  check(leadIds.size === run.leadCounts.discovered && unclosed.size === run.unclosedLeadIds.length &&
    run.unclosedLeadIds.every(id => unclosed.has(id)), "Lead ledger disagrees with the workflow result");

  const body = new Map();
  let current = null;
  for (const line of report.split(/\r?\n/)) {
    if (/^\s*##\s/.test(line)) {
      const section = line.match(/<!-- (\w+) -->\s*$/)?.[1];
      current = section && sections.includes(section) ? section : null;
      check(current, `Unmarked report section: ${line}`);
      if (current) {
        check(!body.has(current), `Repeated report section: ${current}`);
        body.set(current, []);
      }
    } else if (current) {
      body.get(current).push(line.trim());
    } else if (line.trim()) {
      check(/^# [^#]/.test(line), `Report text outside a marked section: ${line}`);
    }
  }
  check(JSON.stringify([...body.keys()]) === JSON.stringify(sections), "Report sections are missing or out of order");

  const sources = new Map();
  for (const line of body.get("Sources") ?? []) {
    if (!line || (reader && /^- \[[^\]]+\]\[S\d+\]$/.test(line))) continue;
    const match = reader ? line.match(/^\[(S\d+)\]: (https?:\/\/\S+)$/)
      : line.match(/^- \[(S\d+)\] (https?:\/\/\S+)(?:\s|$)/);
    if (!check(match, `Invalid source row: ${line}`)) continue;
    check(!sources.has(match[1]), `Repeated source: ${match[1]}`);
    sources.set(match[1], match[2]);
  }
  const claims = new Map();
  const header = ["claim_id", "statement", "risk", "status", "sources", "counter_search", "note"];
  let hasHeader = false;
  for (const line of graph.split(/\r?\n/).filter(line => line.startsWith("|"))) {
    const columns = line.trim().slice(1, -1).split(/(?<!\\)\|/).map(value => value.trim().replace(/\\\|/g, "|"));
    if (columns.every(column => /^:?-+:?$/.test(column))) continue;
    if (!hasHeader && columns.every((column, index) => column === header[index]) && columns.length === header.length) {
      hasHeader = true;
      continue;
    }
    const [id, statement, risk, status, refs, counterSearch] = columns;
    if (!check(columns.length === header.length && /^C\d+$/.test(id) && !claims.has(id) && nonempty(statement) &&
        ["high", "normal", "low"].includes(risk) && statuses.includes(status), `Invalid claim row: ${line}`)) continue;
    const sourceIds = ids(refs, "S");
    check(sourceIds.every(id => sources.has(id)), `Unknown source for ${id}`);
    claims.set(id, { statement, risk, status, sourceIds, counterSearch });
  }
  check(hasHeader, "Claim table header is missing");
  if (boundReview && run.collectionStatus === "no_evidence") {
    check(![...claims.values()].some(claim => claim.status === "supported"),
      "Run without collected evidence cannot report supported claims");
  }
  const keyEvidence = keyEvidenceFormat ? checkKeyEvidence(root, report, claims, sources, check) : null;
  const bindings = keyEvidence ? { evidence: keyEvidence.evidence, sentences: new Map() } : null;

  const verified = new Map();
  const corrections = [];
  if (run.verification) {
    const path = artifactPath(run.verification);
    if (check(handoffs.has(path), "Verification file is not a registered handoff") && !missing.has(path)) {
      const data = JSON.parse(read(path));
      for (const file of data.missing) check(gaps.includes(file), `Verification gap absent from gaps.md: ${file}`);
      for (const claim of data.claims) {
        if (!check(/^C\d+$/.test(claim.id) && !verified.has(claim.id) && nonempty(claim.statement) &&
          statuses.includes(claim.status), `Invalid or repeated verification claim: ${claim.id}`)) continue;
        if (strict || claim.status === "supported") {
          check(Array.isArray(claim.handoffs) && claim.handoffs.length > 0 && claim.handoffs.every(file =>
             artifactPath(file) !== path && handoffs.has(artifactPath(file)) && !missing.has(artifactPath(file)) &&
             !data.missing.some(item => artifactPath(item) === artifactPath(file))), `Unavailable claim handoff for ${claim.id}`);
        }
        if (strict) {
          check(Array.isArray(claim.sources) && claim.sources.every(source =>
            url(source.url) && url(source.accessedUrl) &&
            ["direct", "mirror", "index", "snapshot"].includes(source.accessMethod) && nonempty(source.anchor) &&
            date(source.observedAt) && (source.validAt === "" || date(source.validAt)) && nonempty(source.group) &&
            ["supporting", "contradicting"].includes(source.role)), `Invalid source provenance for ${claim.id}`);
        }
        if (claim.status === "supported") {
          const evidence = claim.sources;
          const supporting = evidence.filter(source => source.role === "supporting");
          const groupByUrl = new Map();
          for (const source of supporting) {
            check(!groupByUrl.has(source.url) || groupByUrl.get(source.url) === source.group,
              `The same source belongs to multiple support groups for ${claim.id}`);
            groupByUrl.set(source.url, source.group);
          }
          const groups = new Set(groupByUrl.values());
          check(evidence.every(source => url(source.url) && nonempty(source.anchor) && date(source.observedAt) &&
            (source.validAt === "" || date(source.validAt)) && nonempty(source.group) &&
            ["supporting", "contradicting"].includes(source.role)), `Invalid evidence for ${claim.id}`);
          check(groups.size >= 2 || (groups.size === 1 && nonempty(claim.singleSourceReason)),
            `Independent support or single-source reason missing for ${claim.id}`);
          check(nonempty(claim.counterSearch) && !/^[-—–]+$/.test(claim.counterSearch.trim()),
            `Counter-search missing for ${claim.id}`);
          if (reader && evidence.some(source => source.role === "contradicting")) {
            check(nonempty(claim.resolution) && !/^[-—–]+$/.test(claim.resolution.trim()),
              `Contradicting evidence has no resolution for ${claim.id}`);
          }
        }
        verified.set(claim.id, claim);
      }
      if (deliveryContract) {
        check(Array.isArray(data.corrections), "Missing verification corrections list");
        for (const correction of Array.isArray(data.corrections) ? data.corrections : []) {
          if (check(nonempty(correction?.supersededText) &&
            ["supported", "refuted"].includes(verified.get(correction?.claimId)?.status),
          "Correction must identify an outdated statement and its adjudicated claim")) {
            corrections.push(correction);
          }
        }
      }
    }
  }
  if (corrections.length) {
    const title = report.split(/\r?\n/).find(line => /^# [^#]/.test(line)) ?? "";
    const conclusions = claimText([title, ...(body.get("Summary") ?? []), ...(body.get("Findings") ?? [])].join("\n"));
    for (const { claimId, supersededText } of corrections) {
      const oldText = claimText(supersededText);
      check(oldText && !conclusions.includes(oldText), `Superseded statement still appears in conclusions (${claimId}): ${supersededText}`);
    }
  }
  for (const [id, claim] of claims) {
    const verdict = verified.get(id);
    if (strict && verdict) check(verdict.status === claim.status, `Claim status differs from verification: ${id}`);
    const numeric = strict && numbers(claim.statement).length > 0;
    if (claim.status !== "supported" || (claim.risk !== "high" && !verdict && !numeric)) continue;
    if (!check(verdict?.status === "supported" && verdict.statement === claim.statement,
      `Supported high-risk claim lacks matching verification: ${id}`)) continue;
    const registered = new Set(claim.sourceIds.map(ref => sources.get(ref)));
    check(verdict.sources.every(source => registered.has(source.url) || (strict && registered.has(source.accessedUrl))),
      `Verification sources missing for ${id}`);
    check(claim.counterSearch === verdict.counterSearch, `Counter-search differs for ${id}`);
  }

  for (const section of ["Summary", "Findings"]) {
    if (reader) {
      const lines = body.get(section) ?? [];
      if (section === "Summary" && lines.includes("<!-- no_supported_claims -->")) {
        const content = lines.filter(Boolean);
        check(content.length === 2 && content[1] === "<!-- no_supported_claims -->" &&
          !numbers(content[0]).length && ![...content[0].matchAll(citation)].length,
        "Summary with no supported claims must state the limitation in one line followed by its marker");
        check(![...claims.values()].some(claim => claim.status === "supported"),
          "Summary declares no supported claims but the claim table contains supported claims");
      } else {
        if (section === "Summary") check(lines.some(line => line.startsWith("<!-- claims:")),
          "Summary has no answer or no-supported-claims marker");
        checkReaderParagraphs(lines, section, claims, sources, verified, check, strict, bindings,
          section === "Summary" && run.deliveryMode === "practice");
      }
      continue;
    }
    for (const line of body.get(section) ?? []) {
      if (!line) continue;
      const match = line.match(/^- \[(C\d+)\]\s+(.+?)\s+(\[S\d+\](?:\s*\[S\d+\])*)$/);
      if (!check(match, `Missing claim and source IDs in ${section}: ${line}`)) continue;
      const [, id, statement, citation] = match;
      const claim = claims.get(id);
      if (!check(claim?.status === "supported", `Report asserts an unsupported claim: ${id}`)) continue;
      check(statement === claim.statement, `Report wording differs from the claim table: ${id}`);
      const refs = new Set(ids(citation, "S"));
      check(refs.size === new Set(claim.sourceIds).size && claim.sourceIds.every(ref => refs.has(ref)),
        `Report sources differ from the claim table: ${id}`);
    }
  }
  if (reader) {
    for (const section of ["Disagreements", "Gaps", "Sources", "Method"]) {
      for (const line of body.get(section) ?? []) {
        for (const [, , id] of line.matchAll(citation)) check(sources.has(id), `Unknown source in ${section}: ${id}`);
      }
    }
  }
  if (strict) {
    for (const section of ["Disagreements", "Gaps"]) {
      const lines = body.get(section) ?? [];
      checkReaderParagraphs(lines, section, claims, sources, verified, check, true, bindings);
    }
    const required = run.requiredQuestions ?? [];
    const coverage = new Map();
    for (const section of ["Summary", "Findings", "Disagreements", "Gaps"]) {
      const lines = body.get(section) ?? [];
      for (const [index, line] of lines.entries()) {
        const entry = line.match(/^<!-- coverage: (Q\d+) (answered|partial|unresolved) -->$/);
        if (!entry) continue;
        const previous = lines[index - 1] ?? "";
        const answerClaims = previous.match(/^<!-- claims: (C\d+(?: C\d+)*) -->$/)?.[1].split(" ") ?? [];
        if (boundReview && run.collectionStatus === "no_evidence") {
          check(entry[2] === "unresolved", `Question without collected evidence must be unresolved: ${entry[1]}`);
        }
        check(answerClaims.length ||
          (section === "Gaps" && entry[2] === "unresolved" && /^###\s/.test(previous)),
        `Answer status must follow its evidence or a specific unresolved heading: ${entry[1]}`);
        if (entry[2] === "answered") {
          check(answerClaims.some(id => claims.get(id)?.status === "supported" &&
            (!boundReview || verified.get(id)?.status === "supported")),
            `Answered question lacks a ${boundReview ? "cross-verified" : "supported"} claim: ${entry[1]}`);
        }
        check(!coverage.has(entry[1]), `Repeated answer status: ${entry[1]}`);
        coverage.set(entry[1], entry[2]);
      }
    }
    check(coverage.size === required.length && required.every(question => coverage.has(question.id)),
      "Report must record one answer status for each required question");
    if (requireReview || run.status === "validated") {
      const review = JSON.parse(read(resolve(root, "scratch/editorial-review.json")));
      const hash = sha256(readFileSync(resolve(root, "report.md")));
      check(review.reportSha256 === hash, "Editorial review is stale for this report");
      check(review.verdict === "pass" && Array.isArray(review.issues) && review.issues.length === 0,
        "Editorial review has unresolved issues");
      check(required.every(question => review.questions?.[question.id] === coverage.get(question.id)),
        "Editorial review did not confirm every required question");
      if (bindings) {
        check(review.keyEvidenceSha256 === keyEvidence.sha256, "Editorial review is stale for this key evidence file");
        if (boundReview) {
          check(review.reviewInputsSha256 === reviewHashes(root).reviewInputsSha256,
            "Editorial review is stale for this research input");
        }
        checkSentenceReview(report, review, keyEvidence.evidence, bindings.sentences, claims, sources, check);
      } else {
        const summaryIds = (body.get("Summary") ?? []).flatMap(line => line.match(/^<!-- claims: (.+) -->$/)?.[1].split(" ") ?? []);
        const usedIds = [...new Set([...body.values()].flatMap(lines =>
          lines.flatMap(line => line.match(/^<!-- claims: (.+) -->$/)?.[1].split(" ") ?? [])))];
        const reviewedIds = [...new Set([...summaryIds, ...usedIds.filter(id => claims.get(id)?.risk === "high" || verified.has(id))])];
        check(reviewedIds.every(id => nonempty(review.checkedClaims?.[id])),
          "Editorial review did not record evidence for every key claim");
      }
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (!process.argv[2]) throw new Error("Usage: node validate-delivery.mjs <outDir> [--review | --review-inputs]");
    const errors = validateDelivery(process.argv[2], { requireReview: process.argv.includes("--review") });
    if (errors.length) throw new Error(errors.join("\n"));
    if (process.argv.includes("--review-inputs")) console.log(JSON.stringify(reviewHashes(process.argv[2])));
    else console.log("Delivery structure and evidence links verified.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

import { readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { createHash } from "node:crypto";

const factSpan = /<!-- fact: (F\d+) -->([^\r\n]+?)<!-- \/fact -->/g;
const reviewSpan = /<!-- review: (R\d+) -->([^\r\n]+?)<!-- \/review -->/g;
const text = value => typeof value === "string" && value.trim().length > 0;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const methods = ["direct", "mirror", "index", "snapshot"];
const unresolvedReasons = ["insufficient_evidence", "source_unavailable", "conflicting_evidence", "budget_exhausted"];

export const factIds = value => [...value.matchAll(factSpan)].map(match => match[1]);
export const reviewIds = value => [...value.matchAll(reviewSpan)].map(match => match[1]);
const visible = value => value.replace(factSpan, "$2");
export const unmarkedReportText = value => visible(value.replace(reviewSpan, "$2"));

function collectSpans(report, pattern, label, check) {
  const spans = [...report.matchAll(pattern)];
  check(spans.length === [...report.matchAll(new RegExp("<!-- " + label + ":", "g"))].length &&
    spans.length === [...report.matchAll(new RegExp("<!-- /" + label + " -->", "g"))].length,
    "Malformed " + label + " span");
  return spans;
}

export function checkKeyEvidence(root, report, claims, sources, check) {
  const file = resolve(root, "scratch/key-evidence.json");
  const bytes = readFileSync(file);
  const records = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
  const evidence = new Map();
  for (const entry of records) {
    const { id, claimId, sourceId, excerpt, anchor, accessedUrl, observedAt, accessMethod, kind } = entry;
    if (!check(/^F\d+$/.test(id) && !evidence.has(id) && claims.has(claimId) &&
        claims.get(claimId).sourceIds.includes(sourceId) && sources.has(sourceId) &&
        /^https?:\/\/\S+$/.test(accessedUrl) && methods.includes(accessMethod) &&
        text(excerpt) && text(anchor) && /^\d{4}-\d{2}-\d{2}$/.test(observedAt),
      "Invalid key evidence record: " + id)) continue;
    evidence.set(id, entry);
    check(accessedUrl === sources.get(sourceId), "Key evidence URL differs from the cited source: " + id);
    if (kind === "quote") {
      check(text(entry.quote) && excerpt.includes(entry.quote), "Quote is not verbatim in the excerpt: " + id);
    } else if (kind === "value") {
      check(text(entry.label) && text(entry.value) && typeof entry.unit === "string" && text(entry.scope) &&
        typeof entry.denominator === "string" && text(entry.sourceValue) && excerpt.includes(entry.sourceValue),
        "Missing value, unit, scope or source value: " + id);
      if (entry.derivation) {
        check(text(entry.derivation.formula) && text(entry.derivation.rounding) &&
          Array.isArray(entry.derivation.inputs) && entry.derivation.inputs.length > 0 &&
          entry.derivation.inputs.every(input => text(input.label) && text(input.value) && text(input.anchor) &&
            /^https?:\/\/\S+$/.test(input.accessedUrl)), "Incomplete derivation: " + id);
      } else {
        const normalized = value => value.normalize("NFKC").replace(/[\s,]/g, "");
        check(text(entry.value) && text(entry.sourceValue) &&
          normalized(entry.value) === normalized(entry.sourceValue), "Value differs from the source excerpt: " + id);
      }
      if (entry.unit) check(text(entry.sourceUnit) && excerpt.includes(entry.sourceUnit) &&
        entry.unit.trim().normalize("NFKC") === entry.sourceUnit.trim().normalize("NFKC"),
        "Unit differs from the source excerpt: " + id);
    } else {
      check(false, "Unknown key evidence kind: " + id);
    }
    if (entry.snapshot) {
      try {
        const scratch = realpathSync(resolve(root, "scratch"));
        const snapshot = realpathSync(resolve(root, entry.snapshot.path));
        check(snapshot.startsWith(scratch + sep) && /^[a-f0-9]{64}$/.test(entry.snapshot.sha256) &&
          digest(readFileSync(snapshot)) === entry.snapshot.sha256, "Invalid evidence snapshot: " + id);
      } catch {
        check(false, "Unreadable evidence snapshot: " + id);
      }
    }
  }
  const used = new Set();
  for (const [, id, span] of collectSpans(report, factSpan, "fact", check)) {
    used.add(id);
    const entry = evidence.get(id);
    if (!check(entry, "Unknown key evidence ID: " + id)) continue;
    const expected = entry.kind === "quote" ? entry.quote : entry.label + entry.value + entry.unit;
    check(span === expected, "Key evidence text differs from its bound value or quote: " + id);
  }
  for (const id of evidence.keys()) check(used.has(id), "Unused key evidence record: " + id);
  return { evidence, sha256: digest(bytes) };
}

export function checkSentenceReview(report, review, evidence, requiredBySentence, claims, sources, check) {
  const spans = new Map();
  const marked = collectSpans(report, reviewSpan, "review", check);
  for (const [, id, span] of marked) {
    check(!spans.has(id), "Repeated sentence ID: " + id);
    spans.set(id, span);
  }
  for (const fact of report.matchAll(factSpan)) {
    const factId = fact[1];
    check(marked.some(span => span.index < fact.index && span.index + span[0].length >= fact.index + fact[0].length),
      "Key evidence must appear in a reviewed sentence: " + factId);
  }
  const reviewById = new Map();
  for (const entry of review.sentences ?? []) {
    const { id, sentence, claimIds, evidenceIds, verdict, reason, excerpts, fragment } = entry;
    const span = spans.get(id);
    if (!check(span && !reviewById.has(id), "Unknown or repeated sentence review: " + id)) continue;
    reviewById.set(id, entry);
    check(sentence === visible(span), "Sentence review text differs from final report: " + id);
    const binding = requiredBySentence.get(id);
    check(Array.isArray(claimIds) && claimIds.length > 0 && claimIds.every(claim =>
      claims.has(claim) && (!binding || binding.allowedClaims.includes(claim))),
      "Invalid reviewed claim IDs: " + id);
    const expected = factIds(span);
    check(Array.isArray(evidenceIds) && evidenceIds.length === expected.length &&
      expected.every((fact, index) => fact === evidenceIds[index] && claimIds?.includes(evidence.get(fact)?.claimId)),
    "Sentence evidence bindings disagree: " + id);
    check(text(reason) && ["supported", "overstated", "contradicted", "unconfirmed"].includes(verdict),
      "Missing sentence verdict or reason: " + id);
    if (verdict === "overstated" || verdict === "contradicted") {
      check(text(fragment) && visible(span).includes(fragment), "Missing exact disputed fragment: " + id);
    }
    check(Array.isArray(excerpts) && excerpts.every(item =>
      sources.has(item.sourceId) && text(item.anchor) && text(item.excerpt) &&
      ["supporting", "contradicting"].includes(item.role) &&
      claimIds?.some(claim => claims.get(claim)?.sourceIds.includes(item.sourceId))), "Invalid sentence evidence: " + id);
    if (verdict === "supported") {
      check(claimIds?.every(claim => excerpts?.some(item =>
        item.role === "supporting" && claims.get(claim)?.sourceIds.includes(item.sourceId))),
      "Supported sentence lacks an excerpt for each claim: " + id);
    }
    const contextual = binding?.section;
    const isContextual = contextual === "Gaps" || contextual === "Disagreements";
    check(verdict === "supported" || (verdict === "unconfirmed" && isContextual &&
      unresolvedReasons.includes(entry.unconfirmedReason) && claimIds?.length > 0 &&
      claimIds.every(claim => ["partial", "unresolved"].includes(claims.get(claim)?.status))),
    "Unresolved sentence review: " + id);
  }
  check(reviewById.size === spans.size, "Editorial review did not cover every marked sentence");
  for (const { ids, claims: requiredClaims } of new Set(requiredBySentence.values())) {
    check(requiredClaims.every(claim => ids.some(id => reviewById.get(id)?.claimIds?.includes(claim))),
      "Editorial review did not cover each key claim occurrence: " + requiredClaims.join(" "));
  }
}

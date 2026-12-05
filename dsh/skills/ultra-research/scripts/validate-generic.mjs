/**
 * Generic delivery validator for ultra-research profiles:
 * report / person / table. Reader-v4 uses validate-delivery.mjs.
 *
 * Usage: node validate-generic.mjs <outDir>
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const allowed = new Set([
  "brief.md", "report.md", "claim-graph.md", "gaps.md", "run.json",
  "waves", "scratch", "archive",
]);
const statuses = new Set(["supported", "partial", "refuted", "unresolved"]);

const read = path => readFileSync(path, "utf8").replace(/^\uFEFF/, "");
const nonempty = value => typeof value === "string" && value.trim().length > 0;

export function validateGeneric(directory) {
  const root = resolve(directory);
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
    return condition;
  };

  for (const entry of readdirSync(root)) {
    check(allowed.has(entry), `Unexpected run entry: ${entry}`);
  }
  const run = JSON.parse(read(resolve(root, "run.json")));
  check(["pending_validation", "validated"].includes(run.status), "Run is not pending_validation or validated");
  check(typeof run.reportFormat === "string" && run.reportFormat.startsWith("generic-"),
    "Not a generic-format run");
  check(typeof run.deliverable?.profile === "string", "Missing deliverable profile");
  const report = read(resolve(root, "report.md"));
  const graph = read(resolve(root, "claim-graph.md"));
  const gaps = read(resolve(root, "gaps.md"));
  const archiveSourcesPath = resolve(root, "archive", "sources.md");
  const sourceText = report + "\n" + (existsSync(archiveSourcesPath) ? read(archiveSourcesPath) : "");
  check(nonempty(report), "report.md is empty");
  check(nonempty(gaps), "gaps.md is empty");

  const sources = new Map();
  for (const line of sourceText.split(/\r?\n/)) {
    const match = line.match(/^\[(S\d+)\]:\s*(https?:\/\/\S+)\s*$/) ??
      line.match(/^-\s+\[(S\d+)\]\s+(https?:\/\/\S+)\s*$/) ??
      line.match(/^\|\s*(S\d+)\s*\|[^|]*?(https?:\/\/\S+)/);
    if (!match) continue;
    check(!sources.has(match[1]), `Repeated source: ${match[1]}`);
    sources.set(match[1], match[2]);
  }
  const refs = new Set([...report.matchAll(/\[(S\d+)\]/g)].map(match => match[1]));
  for (const ref of refs) check(sources.has(ref), `Undefined source reference: ${ref}`);
  check(sources.size > 0, "No source definitions found");

  const claims = new Map();
  const header = ["claim_id", "statement", "risk", "status", "sources", "counter_search", "note"];
  let hasHeader = false;
  for (const line of graph.split(/\r?\n/).filter(line => line.startsWith("|"))) {
    const columns = line.trim().slice(1, -1).split(/(?<!\\)\|/).map(value => value.trim().replace(/\\\|/g, "|"));
    if (columns.every(column => /^:?-+:?$/.test(column))) continue;
    if (!hasHeader && columns.length === header.length && columns.every((column, index) => column === header[index])) {
      hasHeader = true;
      continue;
    }
    const [id, statement, risk, status, refsCell] = columns;
    if (!check(columns.length === header.length && /^C\d+$/.test(id) && !claims.has(id) &&
      nonempty(statement) && ["high", "normal", "low"].includes(risk) && statuses.has(status),
    `Invalid claim row: ${line}`)) continue;
    const sourceIds = [...String(refsCell).matchAll(/S\d+/g)].map(match => match[0]);
    check(sourceIds.every(sourceId => sources.has(sourceId)), `Unknown source in ${id}: ${refsCell}`);
    claims.set(id, { status, risk, sourceIds });
  }
  check(hasHeader, "Claim table header is missing");
  check(claims.size > 0, "Claim table has no rows");

  for (const failure of run.failures ?? []) {
    check(gaps.includes(failure.task), `Failure not reported in gaps.md: ${failure.task}`);
  }
  for (const id of run.unclosedLeadIds ?? []) {
    check(new RegExp(`(^|[^A-Za-z0-9])${id}([^0-9]|$)`).test(gaps), `Unclosed lead not reported in gaps.md: ${id}`);
  }

  if (run.deliverable?.profile === "person") {
    const files = run.deliverable.files ?? [];
    check(files.length > 0, "Person archive has no declared files");
    for (const file of files) {
      const path = resolve(root, "archive", file);
      check(existsSync(path) && statSync(path).isFile() && statSync(path).size > 0, `Missing or empty archive file: ${file}`);
    }
  }
  if (run.deliverable?.profile === "table") {
    const columns = run.deliverable.columns ?? [];
    check(columns.length > 0, "Table deliverable has no columns");
    check(columns.every(column => report.includes(column)), "Table columns missing from report.md");
  }

  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (!process.argv[2]) throw new Error("Usage: node validate-generic.mjs <outDir>");
    const errors = validateGeneric(process.argv[2]);
    if (errors.length) {
      console.error(errors.map(error => `- ${error}`).join("\n"));
      process.exitCode = 1;
    } else {
      console.log("generic delivery validation passed");
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

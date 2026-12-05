import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const read = path => JSON.parse(readFileSync(path, "utf8"));
const write = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
};
const now = () => new Date().toISOString();
const empty = topic => ({
  version: 1,
  topic,
  updatedAt: now(),
  counts: { runs: 0, agents: 0, discovered: 0, closed: 0, pending: 0 },
  sourceDomains: [],
  gaps: [],
  runs: [],
});

export function initCoverage(file, topic) {
  if (existsSync(file)) throw new Error(`Coverage index already exists: ${file}`);
  const index = empty(topic);
  write(file, index);
  return index;
}

function addGap(index, key, title, priority = "normal") {
  let gap = index.gaps.find(item => item.key === key);
  if (!gap) {
    const next = index.gaps.reduce((max, item) => Math.max(max, Number(item.id.slice(1))), 0) + 1;
    gap = { id: `G${next}`, key, title, status: "open", priority, note: "", createdAt: now(), closedAt: "" };
    index.gaps.push(gap);
  } else if (gap.status === "closed") {
    gap.status = "open";
    gap.note = gap.note ? `${gap.note}; reopened ${now()}` : `reopened ${now()}`;
    gap.closedAt = "";
  }
  return gap;
}

function reportDomains(runDir) {
  const path = resolve(runDir, "report.md");
  if (!existsSync(path)) return [];
  const text = readFileSync(path, "utf8");
  return [...new Set([...text.matchAll(/https?:\/\/([^/\s)\]|]+)/g)].map(match => match[1].toLowerCase()))];
}

export function addRun(file, runDir) {
  const index = read(file);
  const run = read(resolve(runDir, "run.json"));
  const counts = run.leadCounts ?? {};
  const runId = run.runId ?? runDir;
  const isNew = !index.runs.some(item => item.runId === runId);
  if (isNew) {
    index.counts.agents += run.agents ?? 0;
    index.counts.discovered += counts.discovered ?? 0;
    index.counts.closed += counts.closed ?? 0;
    index.counts.pending += counts.pending ?? 0;
  }
  for (const failure of run.failures ?? []) {
    addGap(index, `failure:${failure.task}`, `失败任务 ${failure.task}`, "high").note = failure.reason ?? "";
  }
  for (const id of run.unclosedLeadIds ?? []) {
    addGap(index, `lead:${id}`, `未闭合线索 ${id}`, "normal");
  }
  for (const domain of reportDomains(runDir)) {
    if (!index.sourceDomains.includes(domain)) index.sourceDomains.push(domain);
  }
  const entry = {
    runId,
    date: (run.completedAt ?? run.createdAt ?? now()).slice(0, 10),
    status: run.status ?? "",
    agents: run.agents ?? 0,
    elapsedMs: run.elapsedMs ?? 0,
    stopReason: run.stopReason ?? "",
    report: run.report ?? "",
  };
  const existing = index.runs.findIndex(item => item.runId === entry.runId);
  if (existing >= 0) index.runs[existing] = entry;
  else index.runs.push(entry);
  index.counts.runs = index.runs.length;
  index.updatedAt = now();
  write(file, index);
  return { gaps: index.gaps.length, open: index.gaps.filter(gap => gap.status === "open").length, runs: index.runs.length };
}

export function closeGap(file, id, note = "") {
  const index = read(file);
  const gap = index.gaps.find(item => item.id === id);
  if (!gap) throw new Error(`Unknown gap: ${id}`);
  gap.status = "closed";
  gap.note = note || gap.note;
  gap.closedAt = now();
  index.updatedAt = now();
  write(file, index);
  return gap;
}

export function listCoverage(file) {
  const index = read(file);
  return {
    topic: index.topic,
    counts: index.counts,
    open: index.gaps.filter(gap => gap.status === "open"),
    closed: index.gaps.filter(gap => gap.status === "closed").length,
    lastRun: index.runs.at(-1) ?? null,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [command, file, ...rest] = process.argv.slice(2);
    if (!command || !file) throw new Error("Usage: coverage.mjs init|add-run|close|list <index.json> [args]");
    if (command === "init") {
      const topicIndex = rest.indexOf("--topic");
      console.log(JSON.stringify(initCoverage(file, topicIndex >= 0 ? rest[topicIndex + 1] : file), null, 2));
    } else if (command === "add-run") {
      const [runDir] = rest;
      if (!runDir) throw new Error("add-run requires a run directory");
      console.log(JSON.stringify(addRun(file, runDir), null, 2));
    } else if (command === "close") {
      const [id] = rest;
      const noteIndex = rest.indexOf("--note");
      if (!id) throw new Error("close requires a gap id");
      console.log(JSON.stringify(closeGap(file, id, noteIndex >= 0 ? rest[noteIndex + 1] : ""), null, 2));
    } else if (command === "list") {
      console.log(JSON.stringify(listCoverage(file), null, 2));
    } else {
      throw new Error(`Unknown command: ${command}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

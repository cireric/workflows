import { lstatSync, mkdirSync, mkdtempSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function entry(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export function initRun(cwd, projectRoot) {
  const start = realpathSync(cwd);
  const name = ".ultra-research";
  const ancestors = [start];
  for (let parent = dirname(start); parent !== ancestors.at(-1); parent = dirname(parent)) {
    ancestors.push(parent);
  }
  const root = projectRoot === undefined
    ? ancestors.find(dir => entry(join(dir, ".git"))) ??
      ancestors.find(dir => entry(join(dir, "AGENTS.md"))?.isFile()) ??
      ancestors.find(dir => entry(join(dir, name))) ?? start
    : realpathSync(resolve(start, projectRoot));
  if (!statSync(root).isDirectory()) throw new Error("Project root must be a directory");
  const boundary = ancestors.indexOf(root);
  const search = boundary < 0 ? [root] : ancestors.slice(0, boundary + 1);
  const existing = search.find(dir => entry(join(dir, name)));
  const base = join(existing ?? root, name);
  if (!existing) mkdirSync(base, { recursive: true });
  if (!entry(base)?.isDirectory()) throw new Error("Expected a regular directory: " + base);

  const createdAt = new Date().toISOString();
  const stamp = createdAt.slice(0, 19).replaceAll("-", "").replaceAll(":", "").replace("T", "-");
  const outDir = mkdtempSync(join(base, stamp + "-"));
  mkdirSync(join(outDir, "waves"));
  mkdirSync(join(outDir, "scratch"));
  const runId = basename(outDir);
  writeFileSync(join(outDir, "run.json"), JSON.stringify({ runId, createdAt, status: "initialized" }, null, 2) + "\n");
  return { outDir, runId, createdAt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length > 3) throw new Error("Usage: node init-run.mjs [project-root]");
    console.log(JSON.stringify(initRun(process.cwd(), process.argv[2])));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

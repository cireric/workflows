import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const personFiles = ["README.md", "profile.md", "timeline.md", "ideas.md", "quotes.md", "channels.md", "sources.md"];

function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

export function prepareReplay(sourceRun, options = {}) {
  const source = resolve(sourceRun);
  if (!existsSync(source) || !statSync(source).isDirectory()) {
    throw new Error("Source run must be a directory");
  }
  for (const required of ["brief.md", "waves"]) {
    if (!existsSync(join(source, required))) throw new Error(`Source run is missing ${required}`);
  }
  const sourceRunJson = existsSync(join(source, "run.json"))
    ? JSON.parse(readFileSync(join(source, "run.json"), "utf8"))
    : {};
  const profile = options.profile ?? "person";
  if (!["report", "person", "table", "reader"].includes(profile)) {
    throw new Error("profile must be report, person, table or reader");
  }
  const stamp = new Date().toISOString().slice(0, 19).replaceAll("-", "").replaceAll(":", "").replace("T", "-");
  const target = resolve(options.outDir ?? join(source, `replay-${stamp}`));
  if (target === source) throw new Error("Replay target must differ from source run");
  ensureDir(target);
  for (const dir of ["waves", "scratch", ...(profile === "person" ? ["archive"] : [])]) {
    ensureDir(join(target, dir));
  }
  copyFileSync(join(source, "brief.md"), join(target, "brief.md"));
  const title = options.title ?? sourceRunJson.topic ?? `Replay: ${basename(source)}`;
  const files = options.files ?? (profile === "person" ? personFiles : []);
  const run = {
    runId: basename(target),
    createdAt: new Date().toISOString(),
    status: "pending_validation",
    reportFormat: profile === "reader" ? "reader-v4" : "generic-v1",
    deliverable: { profile, title, files },
    replaySource: source,
    failures: [],
    unclosedLeadIds: [],
  };
  writeFileSync(join(target, "run.json"), JSON.stringify(run, null, 2) + "\n");
  return { sourceDir: source, outDir: target, profile, title, files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [sourceRun, ...rest] = process.argv.slice(2);
    if (!sourceRun) throw new Error("Usage: node prepare-replay.mjs <sourceRun> [--out <dir>] [--profile person] [--title <title>]");
    const option = (name) => {
      const index = rest.indexOf(name);
      return index >= 0 ? rest[index + 1] : undefined;
    };
    console.log(JSON.stringify(prepareReplay(sourceRun, {
      outDir: option("--out"),
      profile: option("--profile"),
      title: option("--title"),
    }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

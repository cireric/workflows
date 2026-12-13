import { randomUUID } from "node:crypto";
import { closeSync, linkSync, lstatSync, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type Template = { name: string; description: string; hint: string; body: string; project: boolean };
export type Roots = { cwd: string; agentDir: string };

export function templatePath(roots: Roots, form: Template) {
  return join(form.project ? join(roots.cwd, ".pi") : roots.agentDir, "prompts", `${form.name}.md`);
}

export function validName(name: string) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) && name.length <= 252;
}

export function hasParameters(body: string) {
  return /\$(?:\d+|@|ARGUMENTS|\{(?:\d+|@|ARGUMENTS):-[^}]*\}|\{@:\d+(?::\d+)?\})/.test(body);
}

function serialize({ name, description, hint, body }: Template) {
  if (!validName(name)) throw new Error("名称请用小写英文或数字，可用连字符分隔。");
  if (!body.trim()) throw new Error("模板正文不能为空。");
  if (/[\r\n]/.test(description + hint)) throw new Error("描述和参数提示须为单行。");
  const header = ["---"];
  if (description) header.push(`description: ${JSON.stringify(description)}`);
  if (hint) header.push(`argument-hint: ${JSON.stringify(hint)}`);
  // Even without metadata, keep a leading Markdown rule out of Pi's frontmatter parser.
  return [...header, "---", body].join("\n");
}

function ensureDirectory(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) mkdirSync(path, { mode: 0o700 });
  else if (!stat.isDirectory()) throw new Error(`不是普通目录：${path}`);
}

function version(path: string) {
  const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile()) throw new Error(`目标不是普通文件：${path}`);
  return `${path}:${stat.dev}:${stat.ino}:${stat.ctimeNs}:${stat.size}`;
}

/** Returns a confirmation token if the destination exists, undefined after publication. */
export function saveTemplate(roots: Roots, form: Template, confirmed?: string): string | undefined {
  const text = serialize(form);
  const path = templatePath(roots, form);
  const dir = dirname(path);
  ensureDirectory(dirname(dir));
  ensureDirectory(dir);
  const current = version(path);
  if (current && current !== confirmed) return current;
  const temp = join(dir, `.${randomUUID()}.tmp`);
  const fd = openSync(temp, "wx", 0o600);
  let renamed = false;
  try {
    try { writeFileSync(fd, text, "utf8"); } finally { closeSync(fd); }
    if (current) {
      const latest = version(path);
      if (latest && latest !== current) return latest;
      if (latest) {
        renameSync(temp, path);
        renamed = true;
        return;
      }
    }
    linkSync(temp, path); // Publish without replacing a concurrently created file.
  } finally {
    if (!renamed) unlinkSync(temp);
  }
}

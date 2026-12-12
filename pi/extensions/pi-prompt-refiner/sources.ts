import { open, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { MAX_SOURCE, plain, type Source } from "./workflow.ts";

const FILE_LIMIT = 32_000;
const TEXT_EXT = /\.(?:txt|md|markdown|csv|tsv|json|ya?ml|log)$/i;

export async function loadTextSource(cwd: string, path: string): Promise<Source> {
  if (!TEXT_EXT.test(path) || /[\x00-\x1f\x7f]/.test(path)) throw new Error("请选择工作区内的 UTF-8 文本资料（如 .md、.txt、.json）。");
  const root = await realpath(cwd);
  const target = await realpath(resolve(root, path));
  const local = relative(root, target);
  if (!local || isAbsolute(local) || local === ".." || local.startsWith(`..${sep}`) || !TEXT_EXT.test(local)) {
    throw new Error("只允许导入工作区内的文本文件。");
  }
  if (!(await stat(target)).isFile()) throw new Error("只允许导入普通文件。");
  const file = await open(target, "r");
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > FILE_LIMIT) throw new Error("文本文件不能超过 32 KB。");
    const buffer = Buffer.alloc(FILE_LIMIT + 1);
    const { bytesRead } = await file.read({ buffer, offset: 0, length: buffer.length, position: 0 });
    if (bytesRead > FILE_LIMIT || buffer.subarray(0, bytesRead).includes(0)) throw new Error("文件过大或不是普通文本。");
    let text: string;
    try { text = plain(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytesRead))).trim(); }
    catch { throw new Error("文件不是有效的 UTF-8 文本。"); }
    if (!text || text.length > MAX_SOURCE) throw new Error(`资料不能为空或超过 ${MAX_SOURCE} 字符；可先摘录需要的片段。`);
    return { name: plain(basename(local)), text };
  } finally { await file.close(); }
}

export function chatSources(ctx: ExtensionCommandContext): Source[] {
  const history: Source[] = [];
  for (const entry of ctx.sessionManager.getBranch().toReversed()) {
    if (entry.type !== "message") continue;
    const message = entry.message;
    if (message.role !== "user" && message.role !== "assistant") continue;
    const { role, content } = message;
    const raw = typeof content === "string" ? content : content.filter(part => part.type === "text").map(part => part.text).join("\n");
    const text = plain(raw).trim();
    if (!text) continue;
    history.push({ name: `主会话 · ${role === "user" ? "用户" : "助手"} · ${history.length + 1}`,
      text: text.length > MAX_SOURCE ? `${text.slice(0, MAX_SOURCE - 12)}\n…（已截断）` : text });
    if (history.length === 20) break;
  }
  return history;
}

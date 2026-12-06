/**
 * /diff — show uncommitted Git changes in the current repository.
 *
 * Usage: /diff
 */

import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext, KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

type GitResult = {
	stdout: string;
	stderr: string;
	code: number;
};

type StatusEntry = {
	code: string;
	path: string;
	origPath?: string;
};

type FileStat = {
	added: number | null;
	deleted: number | null;
};

const MAX_PATH_WIDTH = 64;
const MAX_PATCH_LINES = 4000;

// Some terminals emit modified PageUp/PageDown CSI sequences or Kitty
// CSI-u codes; accept those in addition to Pi's keybinding match.
const PAGE_UP_PATTERN = /^(?:\x1b\[\[?5(?:;\d+)?[~$^]$|\x1b\[57421(?:;\d+)?u$)/;
const PAGE_DOWN_PATTERN = /^(?:\x1b\[\[?6(?:;\d+)?[~$^]$|\x1b\[57422(?:;\d+)?u$)/;

const isPageUp = (data: string, keybindings: KeybindingsManager): boolean =>
	keybindings.matches(data, "tui.select.pageUp") ||
	matchesKey(data, "pageUp") ||
	matchesKey(data, "ctrl+b") ||
	PAGE_UP_PATTERN.test(data);

const isPageDown = (data: string, keybindings: KeybindingsManager): boolean =>
	keybindings.matches(data, "tui.select.pageDown") ||
	matchesKey(data, "pageDown") ||
	matchesKey(data, "ctrl+f") ||
	PAGE_DOWN_PATTERN.test(data);

const git = async (pi: ExtensionAPI, args: string[], cwd: string): Promise<GitResult> => {
	try {
		const result = await pi.exec("git", args, { cwd, timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
		return { stdout: result.stdout, stderr: result.stderr, code: result.code };
	} catch (error) {
		return {
			stdout: "",
			stderr: error instanceof Error ? error.message : String(error),
			code: 1,
		};
	}
};

/** Parse `git status --porcelain=v1 -z` output. */
const parseStatus = (output: string): StatusEntry[] => {
	const records = output.split("\0");
	const entries: StatusEntry[] = [];

	for (let i = 0; i < records.length; i++) {
		const record = records[i];
		if (!record) continue;

		const code = record.slice(0, 2);
		const path = record.slice(3);
		if (!path) continue;

		let origPath: string | undefined;
		// Renames and copies carry the original path as the next NUL-separated record.
		if (code[0] === "R" || code[0] === "C") {
			origPath = records[++i];
		}

		entries.push({ code, path, origPath });
	}

	return entries;
};

/** Parse `git diff --numstat -z` output. */
const parseNumstat = (output: string): Map<string, FileStat> => {
	const records = output.split("\0");
	const stats = new Map<string, FileStat>();

	for (let i = 0; i < records.length; i++) {
		const record = records[i];
		if (!record) continue;

		const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(record);
		if (!match) continue;

		let path = match[3];
		// Unusual rename form: empty path followed by old and new paths.
		if (path === "") {
			const oldPath = records[++i] ?? "";
			path = records[++i] ?? oldPath;
		}
		if (!path) continue;

		stats.set(path, {
			added: match[1] === "-" ? null : Number(match[1]),
			deleted: match[2] === "-" ? null : Number(match[2]),
		});
	}

	return stats;
};

const mergeNumstat = (first: Map<string, FileStat>, second: Map<string, FileStat>): Map<string, FileStat> => {
	const merged = new Map(first);
	for (const [path, stat] of second) {
		const existing = merged.get(path);
		if (!existing) {
			merged.set(path, stat);
			continue;
		}
		merged.set(path, {
			added: existing.added === null || stat.added === null ? null : existing.added + stat.added,
			deleted: existing.deleted === null || stat.deleted === null ? null : existing.deleted + stat.deleted,
		});
	}
	return merged;
};

const displayPath = (entry: StatusEntry): string => {
	const path = entry.path.replace(/[\t\n\r]/g, " ");
	return entry.origPath ? `${path} ← ${entry.origPath.replace(/[\t\n\r]/g, " ")}` : path;
};

const shorten = (path: string, width: number): string => {
	if (path.length <= width) return path;
	const keep = width - 1;
	const head = Math.ceil(keep / 2);
	const tail = Math.floor(keep / 2);
	return `${path.slice(0, head)}…${path.slice(-tail)}`;
};

const formatCounts = (added: number, deleted: number): string => {
	const parts: string[] = [];
	if (added !== 0) parts.push(`+${added}`);
	if (deleted !== 0) parts.push(`-${deleted}`);
	return parts.join(" ");
};

const formatStat = (stat: FileStat | undefined, code: string): string => {
	if (code === "??") return "new";
	if (!stat) return "";
	if (stat.added === null || stat.deleted === null) return "binary";
	return formatCounts(stat.added, stat.deleted);
};

/** Build the patch for one changed file, including untracked files. */
const getPatch = async (pi: ExtensionAPI, root: string, entry: StatusEntry): Promise<string> => {
	if (entry.code === "??") {
		let info: Awaited<ReturnType<typeof stat>> | undefined;
		try {
			info = await stat(join(root, entry.path));
		} catch {
			info = undefined;
		}
		if (info?.isDirectory()) {
			return `未跟踪目录：${entry.path}\n\nGit 不展示未跟踪目录内每个文件的 diff。`;
		}

		const result = await git(
			pi,
			["diff", "--no-color", "--no-ext-diff", "--no-index", "--", "/dev/null", entry.path],
			root,
		);
		// `git diff --no-index` exits with 1 when differences exist, which is expected.
		return result.stdout || result.stderr || "（空文件）";
	}

	const paths = entry.origPath ? [entry.path, entry.origPath] : [entry.path];
	const baseArgs = ["diff", "--no-color", "--no-ext-diff", "--find-renames"];
	const head = await git(pi, ["rev-parse", "--verify", "-q", "HEAD"], root);

	if (head.code === 0) {
		const result = await git(pi, [...baseArgs, "HEAD", "--", ...paths], root);
		return result.stdout || "（没有文本 diff：可能只是权限/模式变化）";
	}

	// Unborn branch: staged changes and worktree changes form the patch.
	const staged = await git(pi, [...baseArgs, "--cached", "--", ...paths], root);
	const unstaged = await git(pi, [...baseArgs, "--", ...paths], root);
	const parts = [staged.stdout.trim(), unstaged.stdout.trim()].filter(Boolean);
	return parts.length > 0 ? parts.join("\n") : "（没有文本 diff）";
};

const padToWidth = (line: string, width: number): string => {
	const truncated = truncateToWidth(line, width);
	return `${truncated}${" ".repeat(Math.max(0, width - visibleWidth(truncated)))}`;
};

/**
 * Pick a changed file. The custom TUI list keeps the highlighted row across
 * viewer round-trips; RPC falls back to the native selector.
 */
const pickFile = async (
	ctx: ExtensionCommandContext,
	title: string,
	rows: string[],
	initialIndex: number,
): Promise<{ row: string; index: number } | undefined> => {
	if (ctx.mode !== "tui") {
		const row = await ctx.ui.select(title, rows);
		if (row === undefined) return undefined;
		const index = rows.indexOf(row);
		return index >= 0 ? { row, index } : undefined;
	}

	return ctx.ui.custom<{ row: string; index: number } | undefined>((tui, theme, keybindings, done) => {
		const pageSize = Math.max(5, tui.terminal.rows - 6);
		let selected = Math.max(0, Math.min(rows.length - 1, initialIndex));
		let windowStart = 0;

		const ensureVisible = (): void => {
			if (selected < windowStart) windowStart = selected;
			else if (selected >= windowStart + pageSize) windowStart = selected - pageSize + 1;
			windowStart = Math.max(0, Math.min(Math.max(0, rows.length - pageSize), windowStart));
		};
		ensureVisible();

		return {
			render(width: number): string[] {
				ensureVisible();
				const end = Math.min(rows.length, windowStart + pageSize);
				const body: string[] = [];
				for (let index = windowStart; index < end; index++) {
					const line = padToWidth(rows[index], width);
					body.push(index === selected ? theme.bg("selectedBg", theme.fg("text", line)) : line);
				}

				const header = theme.fg("accent", theme.bold(title));
				const footer = theme.fg(
					"dim",
					`${selected + 1}/${rows.length} · ↑↓ 或 j/k 选择 · Enter 查看 · Esc 退出`,
				);
				return [header, ...body, footer].map((line) => truncateToWidth(line, width));
			},
			handleInput(data: string): void {
				let next = selected;
				if (keybindings.matches(data, "tui.select.up") || matchesKey(data, "k")) next -= 1;
				else if (keybindings.matches(data, "tui.select.down") || matchesKey(data, "j")) next += 1;
				else if (isPageUp(data, keybindings)) next -= pageSize;
				else if (isPageDown(data, keybindings)) next += pageSize;
				else if (keybindings.matches(data, "tui.select.confirm")) {
					done({ row: rows[selected], index: selected });
					return;
				} else if (keybindings.matches(data, "tui.select.cancel")) {
					done(undefined);
					return;
				} else {
					return;
				}

				selected = Math.max(0, Math.min(rows.length - 1, next));
				ensureVisible();
				tui.requestRender();
			},
			capturesViewportInput: true,
			invalidate(): void {},
		};
	});
};

/** Scrollable, read-only patch viewer. */
const showPatch = async (ctx: ExtensionCommandContext, entry: StatusEntry, patch: string): Promise<void> => {
	if (ctx.mode !== "tui") {
		ctx.ui.notify(`${entry.path}\n\n${patch}`, "info");
		return;
	}

	const allLines = patch.split("\n");
	const total = allLines.length;
	const lines = total > MAX_PATCH_LINES
		? [...allLines.slice(0, MAX_PATCH_LINES), `… 已截断（共 ${total} 行）`]
		: allLines;
	const lineCount = lines.length;
	let offset = 0;

	await ctx.ui.custom<void>((tui, theme, keybindings, done) => {
		const pageSize = Math.max(5, tui.terminal.rows - 6);
		const maxOffset = Math.max(0, lineCount - pageSize);

		const colorize = (line: string): string => {
			if (line.startsWith("+++ ") || line.startsWith("--- ") || line.startsWith("diff --git")) {
				return theme.fg("muted", line);
			}
			if (line.startsWith("@@")) return theme.fg("accent", line);
			if (line.startsWith("+")) return theme.fg("success", line);
			if (line.startsWith("-")) return theme.fg("error", line);
			if (line.startsWith("\\ No newline")) return theme.fg("dim", line);
			return line;
		};

		return {
			render(width: number): string[] {
				const end = Math.min(lineCount, offset + pageSize);
				const header = theme.fg("accent", theme.bold(`diff: ${entry.path}`));
				const footer = theme.fg(
					"dim",
					`${offset + 1}-${end} / ${lineCount} · ↑↓/j/k 滚动 · PgUp/PgDn/Ctrl+B/F 翻页 · Enter/Esc 返回`,
				);
				return [header, ...lines.slice(offset, end).map(colorize), footer].map((line) =>
					truncateToWidth(line, width),
				);
			},
			handleInput(data: string): void {
				let next = offset;
				if (keybindings.matches(data, "tui.select.up") || matchesKey(data, "k")) next -= 1;
				else if (keybindings.matches(data, "tui.select.down") || matchesKey(data, "j")) next += 1;
				else if (isPageUp(data, keybindings)) next -= pageSize;
				else if (isPageDown(data, keybindings)) next += pageSize;
				else if (
					keybindings.matches(data, "tui.select.confirm") ||
					keybindings.matches(data, "tui.select.cancel")
				) {
					done(undefined);
					return;
				} else {
					return;
				}

				next = Math.max(0, Math.min(maxOffset, next));
				if (next !== offset) {
					offset = next;
					tui.requestRender();
				}
			},
			capturesViewportInput: true,
			invalidate(): void {},
		};
	});
};

const handleDiff = async (pi: ExtensionAPI, ctx: ExtensionCommandContext): Promise<void> => {
	const repo = await git(pi, ["rev-parse", "--show-toplevel"], ctx.cwd);
	if (repo.code !== 0) {
		ctx.ui.notify("当前目录不在 Git 仓库内", "warning");
		return;
	}
	const root = repo.stdout.trim();

	let branch = (await git(pi, ["symbolic-ref", "--short", "-q", "HEAD"], root)).stdout.trim();
	if (!branch) {
		const head = await git(pi, ["rev-parse", "--short", "HEAD"], root);
		branch = head.code === 0 ? `detached @ ${head.stdout.trim()}` : "尚无提交";
	}

	const status = await git(pi, ["status", "--porcelain=v1", "-z", "--untracked-files=normal"], root);
	if (status.code !== 0) {
		ctx.ui.notify(`git status 失败：${status.stderr.trim() || `exit ${status.code}`}`, "error");
		return;
	}

	const entries = parseStatus(status.stdout);
	if (entries.length === 0) {
		ctx.ui.notify("工作区没有未提交的改动", "info");
		return;
	}

	let stats = new Map<string, FileStat>();
	const head = await git(pi, ["rev-parse", "--verify", "-q", "HEAD"], root);
	if (head.code === 0) {
		const numstat = await git(pi, ["diff", "--numstat", "-z", "HEAD"], root);
		if (numstat.code === 0) stats = parseNumstat(numstat.stdout);
	} else {
		// Unborn branch: staged additions plus worktree changes.
		const staged = await git(pi, ["diff", "--numstat", "-z", "--cached"], root);
		const unstaged = await git(pi, ["diff", "--numstat", "-z"], root);
		stats = mergeNumstat(parseNumstat(staged.stdout), parseNumstat(unstaged.stdout));
	}

	const pathWidth = Math.min(
		MAX_PATH_WIDTH,
		Math.max(20, ...entries.map((entry) => displayPath(entry).length)),
	);
	const rows = entries.map((entry) => {
		const path = shorten(displayPath(entry), pathWidth).padEnd(pathWidth);
		const stat = formatStat(stats.get(entry.path), entry.code);
		return `${entry.code}  ${path}  ${stat}`.trimEnd();
	});

	let added = 0;
	let deleted = 0;
	for (const stat of stats.values()) {
		if (stat.added !== null) added += stat.added;
		if (stat.deleted !== null) deleted += stat.deleted;
	}
	const untracked = entries.filter((entry) => entry.code === "??").length;
	const totals = stats.size > 0 ? formatCounts(added, deleted) : "";
	const untrackedNote = untracked > 0 ? ` · ${untracked} 个未跟踪` : "";
	const title = `${root.split("/").pop() || root} [${branch}] · ${entries.length} 项改动${totals ? ` · ${totals}` : ""}${untrackedNote}`;

	if (!ctx.hasUI) {
		if (ctx.mode === "print") console.log([title, ...rows].join("\n"));
		return;
	}

	let selectedIndex = 0;
	while (true) {
		const picked = await pickFile(ctx, `未提交的改动 — ${title}`, rows, selectedIndex);
		if (!picked) return;
		selectedIndex = picked.index;

		const entry = entries[selectedIndex];
		const patch = await getPatch(pi, root, entry);
		await showPatch(ctx, entry, patch);
	}
};

export default function diffExtension(pi: ExtensionAPI): void {
	pi.registerCommand("diff", {
		description: "查看未提交的 Git 改动",
		handler: async (_args, ctx) => {
			await handleDiff(pi, ctx);
		},
	});
}

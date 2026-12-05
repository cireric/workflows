/**
 * pi-prefix-cache — DeepSeek prefix-cache guard for pi.
 *
 * DeepSeek (and every OpenAI-compatible proxy in front of it) reuses a cached
 * prefix only while the leading system message, the tool declarations and the
 * message history stay byte-identical. DeepSeek Harness enforces that by
 * appending a changed system prompt *after* the cached history instead of
 * rewriting message 0 (SystemPromptUpdate = 'in-history').
 *
 * pi 1.7 already does that for its own prompt sections, but a prompt changed at
 * a turn boundary — or a provider whose `supportsMidConvoSystemMessages` compat
 * is off — is folded back into message 0 and voids the whole prefix.
 *
 * This extension freezes the session's first head + tools, turns a head that is
 * a pure append into head + a trailing system message (the prefix survives),
 * and attributes every cache miss to `client` (we changed the prefix) or
 * `provider` (nothing changed and the provider still missed).
 *
 * Env:
 *   PI_PREFIX_FREEZE=0        report only, never rewrite the payload
 *   PI_PREFIX_LOG=<path>      event log (default <agent dir>/prefix-cache.jsonl)
 *   PI_PREFIX_MIN_TOKENS=2000 ignore small requests (titles, warming)
 */
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

type Dict = Record<string, any>;

const STATE_TYPE = "prefix-cache-state";
const MAX_REPAIR_CHARS = 16_000;

const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Plain text of a system message body (string or text parts). */
export function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) {
		return content.map((p) => (p && typeof p === "object" && typeof p.text === "string" ? p.text : "")).join("");
	}
	return "";
}

/**
 * Suffix appended to `frozen` to reach `current`, or null when the change is
 * not a pure append. Only a pure append can be moved behind the cached prefix.
 */
export function appendedSuffix(frozen: string, current: string, maxChars = MAX_REPAIR_CHARS): string | null {
	if (current === frozen || !current.startsWith(frozen)) return null;
	const suffix = current.slice(frozen.length);
	return suffix.trim().length > 0 && suffix.length <= maxChars ? suffix : null;
}

/** Cache share of a provider-reported prompt, 0..1. `input` excludes cache reads. */
export function cacheHitRatio(cacheRead: number, input: number): number {
	const total = cacheRead + Math.max(0, input);
	return total > 0 ? cacheRead / total : 0;
}

/** A miss matters only when the prompt is big enough to be worth attributing. */
export function isCold(cacheRead: number, input: number, minTokens = 2000): boolean {
	const total = cacheRead + Math.max(0, input);
	return total >= minTokens && cacheRead / total < 0.5;
}

function logPath(): string {
	if (process.env.PI_PREFIX_LOG) return normalizePath(process.env.PI_PREFIX_LOG);
	const dir = normalizePath(process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"));
	return join(dir, "prefix-cache.jsonl");
}

/** Accept MSYS-style `/d/...` paths on Windows; everywhere else keep the path as given. */
function normalizePath(path: string): string {
	const m = /^\/([a-zA-Z])\//.exec(path);
	return m ? `${m[1].toUpperCase()}:/${path.slice(3)}` : path;
}

function writeLog(entry: Dict): void {
	try {
		const file = logPath();
		mkdirSync(dirname(file), { recursive: true });
		appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
	} catch {
		/* logging must never break a request */
	}
}

type Drift = {
	headChanged: boolean;
	toolsChanged: boolean;
	historyRewritten: boolean;
	repaired: boolean;
};

export default function (pi: any) {
	const freeze = process.env.PI_PREFIX_FREEZE !== "0";
	const minTokens = Number(process.env.PI_PREFIX_MIN_TOKENS || 2000);

	let frozenHead: string | null = null;
	let frozenText: string | null = null;
	let frozenTools: string | null = null;
	let prev: { hashes: string[] } | null = null;
	let last: Drift | null = null;
	let ctxRef: any = null;
	let sessionId: string | null = null;

	const stats = { requests: 0, cold: 0, clientCold: 0, providerCold: 0, repaired: 0, cacheRead: 0, prompt: 0 };
	const recent: Dict[] = [];

	const persist = (data: Dict) => {
		try {
			pi.appendEntry?.(STATE_TYPE, data);
		} catch {
			/* persistence is best effort */
		}
	};

	const reset = () => {
		frozenHead = frozenText = frozenTools = null;
		prev = last = null;
		stats.requests = stats.cold = stats.clientCold = stats.providerCold = stats.repaired = 0;
		stats.cacheRead = stats.prompt = 0;
		recent.length = 0;
	};

	const record = (entry: Dict) => {
		recent.push(entry);
		if (recent.length > 10) recent.shift();
		writeLog(entry);
	};

	pi.on("session_start", async (_event: any, ctx: any) => {
		reset();
		ctxRef = ctx;
	});

	/** Restore the frozen prefix of this branch so a restart does not void it. */
	const restore = (ctx: any) => {
		if (frozenHead !== null || !ctx?.sessionManager) return;
		try {
			const entries = ctx.sessionManager.getEntries();
			for (const entry of entries) {
				if (entry?.type === "custom" && entry.customType === STATE_TYPE && entry.data?.headText) {
					frozenHead = entry.data.head;
					frozenText = entry.data.headText;
					frozenTools = entry.data.tools;
				}
			}
		} catch {
			/* no session yet */
		}
	};

	pi.on("before_provider_request", (event: any, ctx: any) => {
		// A side request (title, subagent) must not inherit this session's contract.
		const id = ctx?.sessionManager?.getSessionId?.() ?? null;
		if (id !== sessionId) {
			sessionId = id;
			reset();
		}
		restore(ctx);
		const payload: Dict | undefined = event?.payload;
		const messages: Dict[] | undefined = payload?.messages;
		if (!Array.isArray(messages) || messages.length === 0) return;
		const head = messages[0];
		if (head?.role !== "system" && head?.role !== "developer") return;
		if (typeof head.content !== "string") return;

		const headText: string = head.content;
		const headDigest = sha(headText);
		const toolsDigest = sha(JSON.stringify(payload.tools ?? []));
		const hashes = messages.slice(1).map((m) => sha(JSON.stringify(m)));

		// A title/summary side request reuses the session but not its prompt; a
		// compaction reboot has the same shape but keeps a long history.
		if (frozenText !== null && frozenHead !== null && !headText.startsWith(frozenText.slice(0, 200))) {
			if (messages.length <= 3) return;
			frozenHead = headDigest;
			frozenText = headText;
			frozenTools = toolsDigest;
			prev = { hashes };
			persist({ head: headDigest, headText, tools: toolsDigest });
			record({ kind: "rebased", headTo: headDigest });
			return;
		}

		const headChanged = frozenHead !== null && headDigest !== frozenHead;
		const toolsChanged = frozenTools !== null && toolsDigest !== frozenTools;
		// A new message list must extend the previous one; anything else is a rewrite.
		const historyRewritten =
			prev !== null && (hashes.length < prev.hashes.length || prev.hashes.some((h, i) => hashes[i] !== h));

		let repaired = false;
		let outbound = payload;
		if (freeze && headChanged && frozenText !== null) {
			const suffix = appendedSuffix(frozenText, headText);
			if (suffix !== null) {
				outbound = {
					...payload,
					messages: [{ ...head, content: frozenText }, ...messages.slice(1), { role: head.role, content: suffix }],
				};
				repaired = true;
			}
		}

		last = { headChanged, toolsChanged, historyRewritten, repaired };
		stats.requests += 1;
		if (repaired) stats.repaired += 1;

		if (frozenHead === null) {
			frozenHead = headDigest;
			frozenText = headText;
			frozenTools = toolsDigest;
			persist({ head: headDigest, headText, tools: toolsDigest });
		}
		prev = { hashes };

		if (headChanged || toolsChanged || historyRewritten) {
			record({ kind: "drift", headChanged, toolsChanged, historyRewritten, repaired, headTo: headDigest });
		}
		if (repaired) return outbound;
	});

	pi.on("message_end", async (event: any) => {
		const message: Dict | undefined = event?.message;
		if (message?.role !== "assistant" || !last) return;
		const usage: Dict | undefined = message.usage;
		if (!usage) return;

		const drift = last;
		last = null;
		const cacheRead = Number(usage.cacheRead ?? 0);
		const input = Number(usage.input ?? 0);
		stats.cacheRead += cacheRead;
		stats.prompt += cacheRead + input;

		if (!isCold(cacheRead, input, minTokens)) return;
		stats.cold += 1;
		const cause = drift.headChanged || drift.toolsChanged || drift.historyRewritten ? "client" : "provider";
		if (cause === "client") stats.clientCold += 1;
		else stats.providerCold += 1;
		record({
			kind: "cold",
			cause,
			cacheRead,
			input,
			hit: Number(cacheHitRatio(cacheRead, input).toFixed(3)),
			...drift,
		});
	});

	pi.registerCommand("prefix-cache", {
		description: "Show prefix-cache hit rate and miss attribution",
		handler: async (_args: string, ctx: any) => {
			const hit = stats.prompt > 0 ? ((stats.cacheRead / stats.prompt) * 100).toFixed(1) : "-";
			const lines = [
				`prefix-cache: ${stats.requests} requests, ${hit}% token hit`,
				`cold ${stats.cold} — client ${stats.clientCold}, provider ${stats.providerCold}, repaired ${stats.repaired}`,
				`freeze ${freeze ? "on" : "off"}, log ${logPath()}`,
			];
			if (recent.length === 0) lines.push("no drift or cold requests yet");
			for (const e of recent.slice(-5)) {
				const flags =
					(e.headChanged ? " head" : "") + (e.toolsChanged ? " tools" : "") + (e.historyRewritten ? " history" : "");
				lines.push(
					e.kind === "cold"
						? `cold ${e.cause}: hit ${e.hit} (${e.cacheRead}/${e.cacheRead + e.input})${flags}`
						: `drift ${e.repaired ? "repaired" : "unrepaired"}${flags}`,
				);
			}
			(ctx ?? ctxRef).ui.notify(lines.join("\n"), "info");
		},
	});
}

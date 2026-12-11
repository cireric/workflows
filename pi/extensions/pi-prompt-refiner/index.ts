// Pi 1.9+ extension. No session or settings writes.
import { open, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { copyToClipboard, type ExtensionAPI, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Editor, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { buildMarkdown, MAX_INPUT, MAX_ROUNDS, MAX_SOURCE, MAX_SOURCES, plain, requestDecision,
  type Answer, type Draft, type Question, type Request, type Source } from "./workflow.ts";

const COMMAND = "prompt-refiner";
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

function chatSources(ctx: ExtensionCommandContext): Source[] {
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

type Page = "idea" | "sources" | "chat" | "file" | "source" | "question" | "custom" | "draft" | "compare" | "revise" | "pick-pending" | "focus-answer" | "working";

export async function openPrompt(ctx: ExtensionCommandContext): Promise<void> {
  const model = ctx.model;
  if (!model) { ctx.ui.notify("请先选择会话模型。", "warning"); return; }
  const modelName = `${model.provider}/${model.id}`;

  await ctx.ui.custom<void>((tui, theme, _keys, done) => {
    let page: Page = "idea";
    let idea = "";
    let sources: Source[] = [];
    let choices: Source[] = [];
    let choice = 0;
    let candidate: Source | undefined;
    let answers: Answer[] = [];
    let batch: (string | null | undefined)[] = [];
    let questions: Question[] = [];
    let question = 0;
    let pendingIndex = 0;
    let focusedAnswer: { question: string; answer: string } | undefined;
    let rounds = 0;
    let revisions: string[] = [];
    let draft: Draft | undefined;
    let markdown = "";
    let copied = false;
    let copying = false;
    let confirming = false;
    let note = "";
    let offset = 0;
    let maxOffset = 0;
    let pending: { controller: AbortController; back: Page } | undefined;
    let disposed = false;
    let wrapped: { width: number; body: string; lines: string[] } | undefined;

    const editor = new Editor(tui, { borderColor: s => theme.fg("accent", s), selectList: {
      selectedPrefix: s => theme.fg("accent", s), selectedText: s => theme.fg("accent", s),
      description: s => theme.fg("muted", s), scrollInfo: s => theme.fg("dim", s), noMatch: s => theme.fg("warning", s),
    } });
    const typing = () => page === "idea" || page === "file" || page === "custom" || page === "revise" || page === "focus-answer";
    const selectedPending = () => draft?.pending[pendingIndex] ?? "";
    const renderAgain = () => tui.requestRender();
    function go(next: Page, input?: string) {
      page = next; offset = 0; note = ""; confirming = false;
      if (input !== undefined) editor.setText(input);
      else if (next === "idea") editor.setText(idea);
      renderAgain();
    }
    function say(message: string) { note = plain(message).replace(/\n/g, " "); renderAgain(); }
    function cancelWork() {
      if (!pending) return;
      const { controller, back } = pending;
      pending = undefined;
      controller.abort();
      if (back === "focus-answer" || focusedAnswer) {
        focusedAnswer = undefined;
        go("draft");
      } else go(back);
      say("已取消。");
    }
    function work<T>(task: (signal: AbortSignal) => Promise<T>, success: (value: T) => void) {
      const operation = { controller: new AbortController(), back: page };
      pending = operation;
      go("working");
      const timeout = AbortSignal.timeout(120_000);
      const signal = AbortSignal.any([operation.controller.signal, timeout]);
      function failed(error: unknown) {
        if (pending !== operation || disposed) return;
        pending = undefined;
        go(operation.back);
        say(timeout.aborted ? "等待超时，请重试。" : error instanceof Error ? error.message : "操作失败，请重试。");
      }
      timeout.addEventListener("abort", () => failed(new Error("等待超时。")), { once: true });
      void task(signal).then(value => {
        if (pending !== operation || disposed) return;
        pending = undefined;
        success(value);
      }, failed);
    }

    function showQuestions(next: Question[]) {
      questions = next;
      question = 0;
      batch = next.map(() => undefined);
      go("question");
    }

    function generate({ nextAnswers = answers, revision, force = false, manual = false, focus }: {
      nextAnswers?: Answer[]; revision?: string; force?: boolean; manual?: boolean; focus?: typeof focusedAnswer;
    } = {}) {
      const nextRevisions = revision ? [...revisions, revision] : revisions;
      const previous = draft && { body: draft.body, pending: draft.pending, attachments: draft.attachments };
      const request: Request = { idea, sources, answers: nextAnswers, revisions: nextRevisions, previous,
        draftOnly: force || !!revision || (!manual && !focus && rounds >= MAX_ROUNDS),
        userRequestedQuestions: manual, focusQuestion: focus?.question };
      work(signal => requestDecision(ctx, request, signal), result => {
        if (result.kind === "questions") {
          if (focus) focusedAnswer = focus; // Commit the answer only after the updated draft succeeds.
          else {
            answers = nextAnswers;
            if (!manual) rounds++;
          }
          showQuestions(result.questions);
        } else {
          answers = nextAnswers; revisions = nextRevisions; focusedAnswer = undefined;
          draft = result.draft; markdown = buildMarkdown(draft); copied = false;
          go("draft");
          if (manual) say("未发现新的关键问题，已更新成稿。");
        }
      });
    }
    function saveAnswer(answer: string | null) {
      batch[question] = answer;
      const next = batch.findIndex((value, index) => index > question && value === undefined);
      if (next !== -1) question = next;
      else {
        const first = batch.indexOf(undefined);
        if (first !== -1) question = first;
      }
      go("question");
    }
    function submitRound(force: boolean) {
      if (!force && batch.includes(undefined)) { say("请回答或跳过本轮每一题，或按 F4 直接生成草稿。"); return; }
      generate({ force: force || Boolean(focusedAnswer), focus: focusedAnswer,
        nextAnswers: [...answers, ...(focusedAnswer ? [focusedAnswer] : []),
          ...questions.map((q, i) => ({ question: q.text, answer: batch[i] ?? null }))] });
    }
    function submitFocused(value: string, force = false) {
      const answer = plain(value).trim();
      if (!answer || answer.length > MAX_INPUT) { say(`请输入 1–${MAX_INPUT} 字符。`); return; }
      const focus = { question: selectedPending(), answer };
      if (focus.question) generate({ force, focus, nextAnswers: [...answers, focus] });
    }
    function close() {
      if (draft && !copied && !confirming) { confirming = true; renderAgain(); return; }
      done();
    }
    function sourceRoom() {
      if (sources.length < MAX_SOURCES) return true;
      say(`最多导入 ${MAX_SOURCES} 条资料，先移除已有资料。`);
      return false;
    }
    function addSource(source: Source) {
      if (!sourceRoom()) return;
      if (sources.some(item => item.name === source.name && item.text === source.text)) { say("已导入这一条资料。"); return; }
      sources = [...sources, source];
      go("sources");
    }
    function copy() {
      if (copying) return;
      const snapshot = markdown;
      copying = true;
      void copyToClipboard(snapshot).then(() => {
        if (disposed || markdown !== snapshot) return;
        copied = true; say("已提交到系统剪贴板。");
      }, () => { if (!disposed) say("剪贴板不可用，正文仍保留在窗口。"); }).finally(() => { copying = false; });
    }

    editor.onSubmit = (input) => {
      const value = plain(input).trim();
      // Pi clears its Editor before onSubmit; keep failed or cancelled input recoverable.
      editor.setText(input);
      if (!value || value.length > MAX_INPUT) { say(`请输入 1–${MAX_INPUT} 字符。`); return; }
      if (page === "idea") { idea = value; generate(); }
      else if (page === "revise") generate({ revision: value });
      else if (page === "custom") saveAnswer(value);
      else if (page === "focus-answer") submitFocused(value);
      else if (page === "file") work(async () => {
        try { return await loadTextSource(ctx.cwd, value); }
        catch (error) {
          if (error instanceof Error && !("code" in error)) throw error;
          throw new Error("无法读取该文件；请检查路径和权限。");
        }
      }, source => { candidate = source; go("source"); });
    };

    function handleInput(data: string) {
      const key = (name: Parameters<typeof matchesKey>[1]) => matchesKey(data, name);
      if (confirming) {
        if (key("enter") || key("escape")) done();
        else if (key("backspace")) { confirming = false; renderAgain(); }
        return;
      }
      if (key("escape") || key("ctrl+c")) {
        if (page === "working") cancelWork();
        else if (page === "sources") go("idea");
        else if (page === "chat" || page === "file") go("sources");
        else if (page === "source") go("file", editor.getText());
        else if (page === "custom") go("question");
        else if (page === "revise" || page === "compare" || page === "pick-pending" || page === "focus-answer" || (page === "question" && focusedAnswer)) {
          focusedAnswer = undefined;
          go("draft");
        }
        else close();
        return;
      }
      const delta = key("pageUp") ? -8 : key("pageDown") ? 8 : 0;
      const scroll = delta || (page === "draft" || page === "compare" ? Number(key("down")) - Number(key("up")) : 0);
      if (scroll) {
        offset = Math.max(0, Math.min(maxOffset, offset + scroll)); renderAgain(); return;
      }
      if (page === "working") return;
      if (page === "idea" && key("f2")) { idea = editor.getText(); go("sources"); return; }
      if (page === "idea" && key("f4")) {
        const value = plain(editor.getText()).trim();
        if (!value || value.length > MAX_INPUT) { say(`请输入 1–${MAX_INPUT} 字符。`); return; }
        idea = value; generate({ force: true }); return;
      }
      if (page === "focus-answer" && key("f4")) { submitFocused(editor.getText(), true); return; }
      if (typing()) { editor.handleInput(data); renderAgain(); return; }
      if (page === "sources") {
        if (data === "1" && sourceRoom()) {
          choices = chatSources(ctx); choice = 0;
          if (choices.length) go("chat"); else say("当前分支没有可选的文字消息。");
        } else if (data === "2" && sourceRoom()) go("file", "");
        else if (key("backspace")) { sources = sources.slice(0, -1); renderAgain(); }
        else if (key("enter")) go("idea");
      } else if (page === "chat") {
        if (key("up") || key("down")) { choice = (choice + (key("up") ? choices.length - 1 : 1)) % choices.length; go("chat"); }
        else if (key("enter")) addSource(choices[choice]!);
      } else if (page === "source" && key("enter") && candidate) {
        addSource(candidate);
      } else if (page === "question") {
        if (key("tab") || key("shift+tab")) { question = (question + (key("tab") ? 1 : questions.length - 1)) % questions.length; go("question"); }
        else if (key("f5")) submitRound(false);
        else if (key("f4")) submitRound(true);
        else if (data === "a") go("custom", batch[question] ?? "");
        else if (data === "s") saveAnswer(null);
        else if (/^[1-3]$/.test(data)) {
          const picked = questions[question]?.options[Number(data) - 1];
          if (picked) saveAnswer(picked);
        }
      } else if (page === "pick-pending") {
        const count = draft?.pending.length ?? 0;
        if (count && (key("up") || key("down"))) {
          pendingIndex = (pendingIndex + (key("up") ? count - 1 : 1)) % count;
          go("pick-pending");
        } else if (key("enter") && selectedPending()) go("focus-answer", "");
      } else if (page === "compare") {
        if (key("tab")) go("draft");
      } else if (page === "draft") {
        if (key("tab")) go("compare");
        else if (data === "c") copy();
        else if (data === "r") go("revise", "");
        else if (data === "a") {
          if (draft?.pending.length) { pendingIndex = 0; go("pick-pending"); }
          else generate({ manual: true });
        }
      }
    }

    const sourceNames = () => sources.map(source => `• ${source.name} (${source.text.length} 字符)`).join("\n");
    function display(): [string, string, string] {
      switch (page) {
        case "idea": return ["输入想法", `模型：${modelName}\n${sourceNames() || "默认不带入主会话或文件。"}`, "Enter 澄清 · F4 直接出稿 · F2 资料 · Esc 关闭"];
        case "sources": return ["选择资料（选中后随请求发给当前模型）", sourceNames() || "尚未导入资料。", "1 主会话 · 2 文本文件 · Backspace 移除最后一条 · Enter / Esc 返回"];
        case "chat": return [`预览 ${choice + 1}/${choices.length} — ${choices[choice]?.name}`, choices[choice]?.text ?? "", "↑↓ 切换消息 · PgUp/PgDn 滚动 · Enter 加入 · Esc 返回"];
        case "file": return ["文本文件", "输入工作区内的 UTF-8 文本文件路径，不加引号；先预览，再决定是否加入。", "Enter 预览 · Esc 返回"];
        case "source": return [`预览 — ${candidate?.name}`, candidate?.text ?? "", "PgUp/PgDn 滚动 · Enter 加入 · Esc 返回"];
        case "question": {
          const q = questions[question]!;
          const current = batch[question];
          const status = batch.map((value, i) => `${i === question ? "▶" : " "}${i + 1}${value === undefined ? "○" : value === null ? "–" : "✓"}`).join("  ");
          return [focusedAnswer ? "依赖追问 · 最多一次" : `澄清问题 ${question + 1}/${questions.length}`,
            `${focusedAnswer ? `所选事项：${focusedAnswer.question}` : status}\n\n${q.text}\n${q.options.map((option, i) => `${i + 1}. ${option}${i === 0 ? "（推荐）" : ""}`).join("\n")}${current === undefined ? "" : `\n\n当前答复：${current ?? "跳过"}`}`,
            focusedAnswer ? "1–3 选择 · A 自填 · F5 提交 · F4 直接出稿 · Esc 取消" : "1–3 选择 · A 自填 · S 跳过 · Tab 切题 · F5 提交本轮 · F4 出稿"];
        }
        case "custom": return ["自己回答", questions[question]!.text, "Enter 保存 · Esc 返回"];
        case "pick-pending": return [`选择一条待确认事项 ${pendingIndex + 1}/${draft?.pending.length ?? 0}`, selectedPending(), "↑↓ 切换 · Enter 回答此项 · Esc 返回成稿"];
        case "focus-answer": return ["回答选中事项", selectedPending(), "Enter 提交 · F4 直接出稿 · Esc 取消"];
        case "draft": return ["Markdown 提示词预览", markdown, "Tab 对照 · C 复制 · R 修订 · A 继续澄清 · ↑↓ 滚动 · Esc 关闭"];
        case "compare": return ["原文对照 · 不随成稿复制", [
          `原始想法\n${idea}`, `已选资料\n${sourceNames() || "无"}`,
          `可选建议\n${draft?.suggestions.map(item => `• ${item}`).join("\n") || "无"}`,
        ].join("\n\n"), "↑↓/PgUp/PgDn 滚动 · Tab / Esc 返回成稿"];
        case "revise": return ["说说想改什么", "只改你指定的内容，保留已确认的要求。", "Enter 修订 · Esc 返回"];
        case "working": return ["处理中…", `当前模型：${modelName}`, "Esc 取消"];
      }
    }
    const component = {
      get focused() { return editor.focused; },
      set focused(value: boolean) { editor.focused = value; },
      render(width: number) {
        const [title, body, hint] = display();
        const pad = width > 4 ? "  " : "";
        const inner = Math.max(1, width - pad.length * 2);
        const row = (line: string) => {
          const fitted = truncateToWidth(line, inner);
          return `${pad}${fitted}${" ".repeat(Math.max(0, inner - visibleWidth(fitted)))}${pad}`;
        };
        if (!wrapped || wrapped.width !== inner || wrapped.body !== body) {
          wrapped = { width: inner, body, lines: plain(body).replace(/\t/g, "    ").split("\n").flatMap(line => wrapTextWithAnsi(line, inner)) };
        }
        const editLines = typing() && !confirming ? editor.render(inner) : [];
        const height = Math.max(1, tui.terminal.rows - editLines.length - 7);
        maxOffset = Math.max(0, wrapped.lines.length - height);
        offset = Math.min(maxOffset, offset);
        const footer = confirming ? "成稿还没复制。Enter / Esc 放弃，Backspace 留在窗口。" : hint;
        const hints = wrapTextWithAnsi(footer, inner).slice(0, 2).map(line => theme.fg("dim", line));
        return [theme.fg("accent", "─".repeat(width)),
          row(theme.fg("accent", plain(`/${COMMAND} · ${title}${maxOffset ? ` [${offset + 1}/${wrapped.lines.length}]` : ""}`))),
          ...wrapped.lines.slice(offset, offset + height).map(row), ...editLines.map(row),
          ...hints.map(row), ...(note ? [row(theme.fg("warning", note))] : []), theme.fg("accent", "─".repeat(width))];
      },
      handleInput,
      invalidate() { wrapped = undefined; editor.invalidate(); },
      dispose() { disposed = true; pending?.controller.abort(); pending = undefined; },
    };
    return component;
  }, { overlay: true, overlayOptions: { width: "94%", margin: 1 } });
}

export default function promptRefiner(pi: ExtensionAPI) {
  pi.registerCommand(COMMAND, {
    description: "把模糊想法整理为结构化提示词（忽略命令参数）",
    handler: async (_ignored, ctx) => {
      if (ctx.mode !== "tui") { if (ctx.hasUI) ctx.ui.notify(`/${COMMAND} 仅支持 Pi TUI。`, "warning"); return; }
      if (!ctx.isIdle()) { ctx.ui.notify(`请等主会话空闲后再打开 /${COMMAND}。`, "warning"); return; }
      await openPrompt(ctx);
    },
  });
}

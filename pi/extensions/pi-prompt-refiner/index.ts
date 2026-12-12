// Pi 1.9+ extension. Only F7 writes to the main editor; never submit.
import { open, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { copyToClipboard, type ExtensionAPI, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Editor, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { MAX_INPUT, MAX_SOURCE, MAX_SOURCES, plain, requestDecision, type Source } from "./workflow.ts";
import { RefinerSession, type Step } from "./session.ts";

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

type Page = "idea" | "sources" | "chat" | "file" | "source" | "question" | "custom" | "draft" | "edit" | "compare" | "pick-pending" | "focus-answer" | "working";

export async function openPrompt(ctx: ExtensionCommandContext): Promise<void> {
  const model = ctx.model;
  if (!model) { ctx.ui.notify("请先选择会话模型。", "warning"); return; }
  const modelName = `${model.provider}/${model.id}`;

  await ctx.ui.custom<void>((tui, theme, _keys, done) => {
    let page: Page = "idea";
    const session = new RefinerSession((request, signal) => requestDecision(ctx, request, signal));
    const sources = session.sources;
    let choices: Source[] = [];
    let choice = 0;
    let candidate: Source | undefined;
    let batch: (string | null | undefined)[] = [];
    let question = 0;
    let pendingIndex = 0;
    let copying = false;
    let confirming = false;
    let note = "";
    let offset = 0;
    let maxOffset = 0;
    let pageSize = 1;
    let draftOffset = 0;
    let helpReturn: number | undefined;
    let tooSmall = false;
    let pending: { controller: AbortController; back: Page } | undefined;
    let disposed = false;
    let wrapped: { width: number; body: string; lines: string[] } | undefined;

    const createEditor = () => new Editor(tui, { borderColor: s => theme.fg("accent", s), selectList: {
      selectedPrefix: s => theme.fg("accent", s), selectedText: s => theme.fg("accent", s),
      description: s => theme.fg("muted", s), scrollInfo: s => theme.fg("dim", s), noMatch: s => theme.fg("warning", s),
    } });
    const editor = createEditor();
    let bodyEditor: Editor | undefined;
    const openQuestion = () => page === "question" && !session.questions[question]!.options.length;
    const typing = () => page === "idea" || page === "file" || page === "custom" || page === "draft" || page === "focus-answer" || openQuestion();
    const selectedPending = () => session.draft?.pending[pendingIndex] ?? "";
    const renderAgain = () => tui.requestRender();
    function go(next: Page, input?: string) {
      if (next === "compare" || next === "edit") draftOffset = offset;
      offset = (page === "compare" || page === "edit") && next === "draft" ? draftOffset : 0;
      if (page === "edit") bodyEditor = undefined;
      page = next; note = ""; confirming = false; helpReturn = undefined;
      if (input !== undefined) editor.setText(input);
      else if (next === "idea") editor.setText(session.idea);
      renderAgain();
    }
    function say(message: string) { note = plain(message).replace(/\n/g, " "); renderAgain(); }
    function cancelWork() {
      if (!pending) return;
      const { controller, back } = pending;
      pending = undefined;
      controller.abort();
      go(back);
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

    function generate(step: Step = {}) {
      work(signal => session.generate(step, signal), () => {
        if (session.questions.length) {
          question = 0;
          batch = session.questions.map(() => undefined);
          go("question", "");
        } else {
          go("draft", "");
          if (step.manual) say("未发现新的关键问题，已更新成稿。");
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
      go("question", batch[question] ?? "");
    }
    function captureOpenAnswer() {
      if (!openQuestion()) return true;
      const value = plain(editor.getExpandedText()).trim();
      if (value.length > MAX_INPUT) { say(`最多输入 ${MAX_INPUT} 字符。`); return false; }
      batch[question] = value || (batch[question] === null ? null : undefined);
      return true;
    }
    function submitRound(force: boolean) {
      if (!captureOpenAnswer()) return;
      if (!force && batch.includes(undefined)) { say("请回答或跳过本轮每一题，或按 F4 直接生成草稿。"); return; }
      generate({ force, answers: batch.map(answer => answer ?? null) });
    }
    function submitFocused(value: string, force = false) {
      const answer = plain(value).trim();
      if (!answer || answer.length > MAX_INPUT) { say(`请输入 1–${MAX_INPUT} 字符。`); return; }
      const question = selectedPending();
      if (question) generate({ force, focus: { question, answer } });
    }
    function close() {
      if (session.draft && !session.copied && !confirming) { confirming = true; renderAgain(); return; }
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
      sources.push(source);
      go("sources");
    }
    function copy() {
      if (copying) return;
      const snapshot = session.markdown;
      copying = true;
      void copyToClipboard(snapshot).then(() => {
        if (disposed || session.markdown !== snapshot) return;
        session.copied = true; say("已提交到系统剪贴板。");
      }, () => { if (!disposed) say("剪贴板不可用，正文仍保留在窗口。"); }).finally(() => { copying = false; });
    }

    editor.onSubmit = (input) => {
      const value = plain(input).trim();
      // Pi clears its Editor before onSubmit; keep failed or cancelled input recoverable.
      editor.setText(input);
      if (!value || value.length > MAX_INPUT) { say(`请输入 1–${MAX_INPUT} 字符。`); return; }
      if (page === "idea") { session.idea = value; generate(); }
      else if (page === "draft") generate({ revision: value });
      else if (page === "custom" || page === "question") {
        saveAnswer(value);
        if (batch.length === 1) submitRound(false);
      }
      else if (page === "focus-answer") submitFocused(value);
      else if (page === "file") work(async () => {
        try { return await loadTextSource(ctx.cwd, value); }
        catch (error) {
          if (error instanceof Error && !("code" in error)) throw error;
          throw new Error("无法读取该文件；请检查路径和权限。");
        }
      }, source => { candidate = source; go("source"); });
    };

    type KeyCheck = (name: Parameters<typeof matchesKey>[1]) => boolean;
    function fillMainEditor() {
      try {
        if (ctx.ui.getEditorText() !== "") { say("主输入框已有内容，请用 F6 复制。"); return; }
        ctx.ui.setEditorText(session.markdown);
        if (ctx.ui.getEditorText() !== session.markdown) { say("未能确认填入结果，请检查主输入框。"); return; }
      } catch {
        say("主输入框不可用，请用 F6 复制。"); return;
      }
      done();
    }
    function editInput(key: KeyCheck, data: string) {
      if (!bodyEditor) return;
      if (key("f5")) {
        try {
          const changed = session.editBody(bodyEditor.getExpandedText());
          go("draft");
          say(changed ? "已保存正文，未调用模型。" : "正文未变更。");
        } catch (error) { say(error instanceof Error ? error.message : "正文保存失败。"); }
      } else if (key("enter")) bodyEditor.insertTextAtCursor("\n");
      else bodyEditor.handleInput(data);
      renderAgain();
    }
    function draftInput(key: KeyCheck, data: string) {
      if (key("tab")) go("compare");
      else if (key("f6")) copy();
      else if (key("f2") || key("f4") || key("f7") || key("f8")) {
        if (editor.getText()) { say("请先提交修订，或按 Esc 清空输入。"); return; }
        if (key("f7")) fillMainEditor();
        else if (key("f4")) {
          bodyEditor = createEditor();
          bodyEditor.focused = editor.focused;
          bodyEditor.disableSubmit = true;
          bodyEditor.setText(session.draft!.body);
          go("edit");
        } else if (key("f8")) {
          if (session.undo()) { go("draft", ""); say("已恢复上一版。"); }
          else say("没有可恢复的版本。");
        } else if (session.draft?.pending.length) { pendingIndex = 0; go("pick-pending"); }
        else generate({ manual: true });
      } else editor.handleInput(data);
    }
    function questionInput(key: KeyCheck, data: string) {
      if (key("tab") || key("shift+tab")) {
        if (!captureOpenAnswer()) return;
        question = (question + (key("tab") ? 1 : -1) + batch.length) % batch.length;
        go("question", batch[question] ?? "");
      } else if (key("f3")) saveAnswer(null);
      else if (key("f5") || key("f4")) submitRound(key("f4"));
      else if (key("enter") && (!openQuestion() || (!editor.getText() && batch[question] === null))) submitRound(false);
      else if (openQuestion()) editor.handleInput(data);
      else if (data === "a") go("custom", batch[question] ?? "");
      else if (data === "s") saveAnswer(null);
      else if (/^[1-3]$/.test(data)) {
        const picked = session.questions[question]?.options[Number(data) - 1];
        if (picked) saveAnswer(picked);
      }
    }
    function handleInput(data: string) {
      const key: KeyCheck = name => matchesKey(data, name);
      const escape = key("escape") || key("ctrl+c");
      if (tooSmall) {
        if (escape && page === "working") cancelWork();
        else if (escape && !session.draft && page === "idea" && !editor.getText()) done();
        return;
      }
      if (confirming) {
        if (key("enter") || key("escape")) done();
        else if (key("backspace")) { confirming = false; renderAgain(); }
        return;
      }
      if (helpReturn !== undefined && (key("f1") || escape)) {
        offset = helpReturn; helpReturn = undefined; renderAgain(); return;
      }
      if (key("f1") && page !== "working") {
        helpReturn = offset; offset = 0; renderAgain(); return;
      }
      if (escape) {
        if (page === "working") cancelWork();
        else if (page === "sources") go("idea");
        else if (page === "chat" || page === "file") go("sources");
        else if (page === "source") go("file", editor.getText());
        else if (page === "custom") go("question");
        else if (page === "compare" || page === "edit") go("draft");
        else if (page === "draft" && editor.getText()) go("draft", "");
        else if (page === "pick-pending" || page === "focus-answer" || (page === "question" && session.draft)) {
          session.cancelQuestions();
          go("draft", "");
        }
        else close();
        return;
      }
      if (page === "edit" && helpReturn === undefined) { editInput(key, data); return; }
      const delta = key("pageUp") ? -pageSize : key("pageDown") ? pageSize : 0;
      const arrows = helpReturn !== undefined || page === "compare" || (page === "draft" && !editor.getText());
      const scroll = delta || (arrows ? Number(key("down")) - Number(key("up")) : 0);
      if (scroll) {
        offset = Math.max(0, Math.min(maxOffset, offset + scroll)); renderAgain(); return;
      }
      if (page === "working" || helpReturn !== undefined) return;
      if (page === "idea" && key("f2")) { session.idea = editor.getExpandedText(); go("sources"); return; }
      if (page === "idea" && key("f4")) {
        const value = plain(editor.getExpandedText()).trim();
        if (!value || value.length > MAX_INPUT) { say(`请输入 1–${MAX_INPUT} 字符。`); return; }
        session.idea = value; generate({ force: true }); return;
      }
      if (page === "focus-answer" && key("f4")) { submitFocused(editor.getExpandedText(), true); return; }
      if (page === "draft") { draftInput(key, data); renderAgain(); return; }
      if (page === "question") { questionInput(key, data); renderAgain(); return; }
      if (typing()) { editor.handleInput(data); renderAgain(); return; }
      if (page === "sources") {
        if (data === "1" && sourceRoom()) {
          choices = chatSources(ctx); choice = 0;
          if (choices.length) go("chat"); else say("当前分支没有可选的文字消息。");
        } else if (data === "2" && sourceRoom()) go("file", "");
        else if (key("backspace")) { sources.pop(); renderAgain(); }
        else if (key("enter")) go("idea");
      } else if (page === "chat") {
        if (key("up") || key("down")) { choice = (choice + (key("up") ? choices.length - 1 : 1)) % choices.length; go("chat"); }
        else if (key("enter")) addSource(choices[choice]!);
      } else if (page === "source" && key("enter") && candidate) {
        addSource(candidate);
      } else if (page === "pick-pending") {
        const count = session.draft?.pending.length ?? 0;
        if (count && (key("up") || key("down"))) {
          pendingIndex = (pendingIndex + (key("up") ? count - 1 : 1)) % count;
          go("pick-pending");
        } else if (key("enter") && selectedPending()) go("focus-answer", "");
      } else if (page === "compare") {
        if (key("tab")) go("draft");
      }
    }

    const sourceNames = () => sources.map(source => `• ${source.name} (${source.text.length} 字符)`).join("\n");
    function display(): [string, string, string] {
      const { draft, questions, focusQuestion, idea } = session;
      switch (page) {
        case "idea": return ["输入想法", `告诉我你想让 AI 做什么。只在缺少关键信息时追问。\n模型：${modelName}\n${sourceNames() || "默认不带入主会话或文件。"}`, "Enter 智能精炼 · F4 跳过追问 · F2 添加资料 · Esc 关闭"];
        case "sources": return ["选择资料（选中后随请求发给当前模型）", sourceNames() || "尚未导入资料。", "1 主会话 · 2 文本文件 · Backspace 移除最后一条 · Enter / Esc 返回"];
        case "chat": return [`预览 ${choice + 1}/${choices.length} — ${choices[choice]?.name}`, choices[choice]?.text ?? "", "↑↓ 切换消息 · PgUp/PgDn 滚动 · Enter 加入 · Esc 返回"];
        case "file": return ["文本文件", "输入工作区内的 UTF-8 文本文件路径，不加引号；先预览，再决定是否加入。", "Enter 预览 · Esc 返回"];
        case "source": return [`预览 — ${candidate?.name}`, candidate?.text ?? "", "PgUp/PgDn 滚动 · Enter 加入 · Esc 返回"];
        case "question": {
          const q = questions[question]!;
          const current = batch[question];
          const status = batch.map((value, i) => `${i === question ? "▶" : " "}${i + 1}${value === undefined ? "○" : value === null ? "–" : "✓"}`).join("  ");
          const choices = q.options.length === 1 ? "1" : `1–${q.options.length}`;
          const action = openQuestion() ? (batch.length === 1 ? "Enter 提交" : "Enter 保存") : `${choices} 选择 · A 自填 · Enter 提交`;
          return [focusQuestion ? "依赖追问 · 最多一次" : `澄清问题 ${question + 1}/${questions.length}`,
            `${focusQuestion ? `所选事项：${focusQuestion}` : status}\n\n${q.text}\n${q.options.map((option, i) => `${i + 1}. ${option}${i === 0 ? "（推荐）" : ""}`).join("\n")}${current === undefined ? "" : `\n\n当前答复：${current ?? "跳过"}`}`,
            `${action} · F3 跳过${batch.length > 1 ? " · Tab 切题 · F5 提交本轮" : ""} · F4 出稿 · Esc ${draft ? "返回" : "关闭"}`];
        }
        case "custom": return ["自己回答", questions[question]!.text, batch.length === 1 ? "Enter 提交 · Esc 返回" : "Enter 保存 · Esc 返回"];
        case "pick-pending": return [`选择一条待确认事项 ${pendingIndex + 1}/${draft?.pending.length ?? 0}`, selectedPending(), "↑↓ 切换 · Enter 回答此项 · Esc 返回成稿"];
        case "focus-answer": return ["回答选中事项", selectedPending(), "Enter 提交 · F4 直接出稿 · Esc 取消"];
        case "edit": return ["手动编辑正文", "只改正文，待确认事项和附件保持不变。", "F5 保存 · Enter 换行 · Esc 放弃编辑"];
        case "draft": {
          const status = [];
          if (draft?.pending.length) status.push(`${draft.pending.length} 项待确认`);
          if (draft?.attachments.length) status.push(`${draft.attachments.length} 份资料需附带`);
          if (!status.length) status.push(session.markdown === idea ? "已保留原文" : "可直接使用");
          return [status.join(" · "), session.markdown,
            `Enter 修订 · F4 编辑正文 · F6 复制 · F7 填入不发送 · F2 ${draft?.pending.length ? "补答" : "澄清"}${session.canUndo ? " · F8 恢复上一版" : ""} · Tab 对照 · PgUp/PgDn 翻页 · Esc ${editor.getText() ? "清空输入" : "关闭"}`];
        }
        case "compare": return ["原文与成稿对照", [
          `── 原始想法 ──\n${idea}`, `── 精炼成稿 ──\n${session.markdown}`,
          ...(sources.length ? [`── 已选资料 ──\n${sourceNames()}`] : []),
          ...(draft?.suggestions.length ? [`── 可选建议（不复制） ──\n${draft.suggestions.map(item => `• ${item}`).join("\n")}`] : []),
        ].join("\n\n"), "Tab / Esc 返回成稿 · ↑↓ 滚动 · PgUp/PgDn 翻页"];
        case "working": return ["处理中…", `当前模型：${modelName}`, "Esc 取消"];
      }
    }
    const component = {
      get focused() { return editor.focused; },
      set focused(value: boolean) { editor.focused = value; if (bodyEditor) bodyEditor.focused = value; },
      render(width: number) {
        const rows = tui.terminal.rows - 2; // Overlay margin above and below.
        tooSmall = width < 20 || rows < 11;
        if (tooSmall) return [truncateToWidth("请放大终端", width)];
        const [label, content, hint] = display();
        const help = helpReturn !== undefined;
        const body = help ? hint.split(" · ").join("\n") : content;
        const title = help ? `快捷键 · ${label}` : session.nearLimit ? `接近上限 · ${label}` : label;
        const pad = width >= 60 ? "  " : "";
        const inner = width - pad.length * 2;
        const row = (line: string) => {
          const fitted = truncateToWidth(line, inner);
          return `${pad}${fitted}${" ".repeat(Math.max(0, inner - visibleWidth(fitted)))}${pad}`;
        };
        if (!wrapped || wrapped.width !== inner || wrapped.body !== body) {
          wrapped = { width: inner, body, lines: plain(body).replace(/\t/g, "    ").split("\n").flatMap(line => wrapTextWithAnsi(line, inner)) };
        }
        const activeEditor = bodyEditor ?? (typing() ? editor : undefined);
        const editLines = activeEditor && !confirming && !help ? activeEditor.render(inner) : [];
        const border = rows >= 16 ? [theme.fg("accent", "─".repeat(width))] : [];
        const notices = note && !help && !confirming ? [row(theme.fg("warning", note))] : [];
        const available = rows - 1 - 2 * border.length - notices.length - editLines.length;
        const footer = confirming ? "未复制！Enter / Esc 放弃 · Backspace 返回" : help ? "F1 / Esc 返回" : hint;
        let hints = wrapTextWithAnsi(footer, inner);
        if (!confirming && hints.length > Math.min(2, available - 1)) {
          const compact = `${hint.split(" · ")[0]} · F1 帮助`;
          hints = [visibleWidth(compact) <= inner ? compact : "F1 快捷键"];
        }
        pageSize = Math.max(1, available - hints.length);
        const total = wrapped.lines.length;
        maxOffset = Math.max(0, total - pageSize);
        offset = Math.min(maxOffset, offset);
        const progress = maxOffset ? `[${offset + 1}–${offset + pageSize}/${total}] ` : "";
        const prefix = `/${COMMAND} · `;
        const header = `${progress}${title}`;
        return [...border, row(theme.fg("accent", plain(visibleWidth(prefix + header) <= inner ? prefix + header : header))),
          ...wrapped.lines.slice(offset, offset + pageSize).map(row), ...editLines.map(row),
          ...hints.map(line => row(theme.fg("dim", line))), ...notices, ...border];
      },
      handleInput,
      invalidate() { wrapped = undefined; editor.invalidate(); bodyEditor?.invalidate(); },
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

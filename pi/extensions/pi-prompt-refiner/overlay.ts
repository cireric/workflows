import { saveTemplate, templatePath, validName, type Template, type Roots } from "./templates.ts";
import { copyToClipboard, getAgentDir, type ExtensionAPI, type ExtensionCommandContext, type Theme } from "@earendil-works/pi-coding-agent";
import { Editor, matchesKey, type TUI } from "@earendil-works/pi-tui";
import { RefinerSession, type Step } from "./session.ts";
import { chatSources, loadTextSource } from "./sources.ts";
import { Viewport } from "./viewport.ts";
import { decorate, views, type Batch, type View } from "./views.ts";
import { MAX_INPUT, MAX_SOURCES, plain, requestDecision, type Source } from "./workflow.ts";

const fields = ["name", "description", "hint"] as const;
type Commands = ReturnType<ExtensionAPI["getCommands"]>;
const TIMEOUT_SECONDS = 120;
type Page = keyof typeof views;
type Key = (name: Parameters<typeof matchesKey>[1]) => boolean;
type Operation = { controller: AbortController; back: Page; label: string; started: number; stop: () => void };

export class PromptOverlay {
  private ctx: ExtensionCommandContext;
  private tui: TUI;
  private done: () => void;
  private modelName: string;
  private viewport: Viewport;
  private session: RefinerSession;
  private editor: Editor;
  private createEditor: () => Editor;
  private bodyEditor?: Editor;
  private page: Page = "idea";
  private pending?: Operation;
  private disposed = false;
  private copying = false;
  private commands: Commands;
  private roots: Roots;
  private form?: Template;
  private field = 0;
  private preview = false;
  private confirmation?: string;
  private confirming = false;
  private note = "";
  private draftOffset = 0;
  private helpReturn?: number;
  private choices: Source[] = [];
  private choice = 0;
  private sourceIndex = 0;
  private candidate?: Source;
  private batch: Batch = [];
  private question = 0;
  private pendingIndex = 0;

  constructor(ctx: ExtensionCommandContext, tui: TUI, theme: Theme, done: () => void, command: string, modelName: string, commands: Commands) {
    this.commands = commands;
    this.roots = { cwd: ctx.cwd, agentDir: getAgentDir() };
    this.ctx = ctx;
    this.tui = tui;
    this.done = done;
    this.modelName = modelName;
    this.viewport = new Viewport(theme, command);
    this.session = new RefinerSession((request, signal) => requestDecision(ctx, request, signal));
    this.createEditor = () => new Editor(tui, { borderColor: s => theme.fg("accent", s), selectList: {
      selectedPrefix: s => theme.fg("accent", s), selectedText: s => theme.fg("accent", s),
      description: s => theme.fg("muted", s), scrollInfo: s => theme.fg("dim", s), noMatch: s => theme.fg("warning", s),
    } });
    this.editor = this.createEditor();
    this.editor.onSubmit = input => this.submit(input);
  }

  get focused() { return this.editor.focused; }
  set focused(value: boolean) { this.editor.focused = value; if (this.bodyEditor) this.bodyEditor.focused = value; }
  invalidate() { this.viewport.invalidate(); this.editor.invalidate(); this.bodyEditor?.invalidate(); }
  dispose() { this.disposed = true; this.cancel(); }

  private get openQuestion() { return this.page === "question" && !this.session.questions[this.question]!.options.length; }
  private get typing() { return ["idea", "rethink", "file", "custom", "draft", "focus-answer"].includes(this.page) || this.openQuestion; }
  private get selectedPending() { return this.session.draft?.pending[this.pendingIndex] ?? ""; }

  private display(): View {
    const { session, question, batch, sourceIndex, page } = this;
    switch (page) {
      case "idea": return views.idea(this.modelName, session.sources);
      case "restart": return views.restart(session.sources.length, this.editor.getExpandedText());
      case "sources": return views.sources(session.sources, sourceIndex);
      case "selected": return views.selected(session.sources[sourceIndex]!, sourceIndex);
      case "chat": return views.chat(this.choices, this.choice);
      case "source": return views.source(this.candidate);
      case "overview": return views.overview(session, batch);
      case "question": return views.question(session, batch, question);
      case "custom": return views.custom(session.questions[question]!.text, batch.length);
      case "pick-pending": return views[page](session.draft!.pending, this.pendingIndex);
      case "focus-answer": return views[page](this.selectedPending);
      case "overwrite": return views.overwrite(templatePath(this.roots, this.form!));
      case "template": {
        const form = this.form!;
        const path = validName(form.name) ? templatePath(this.roots, form) : "请输入有效名称";
        const conflict = this.commands.some(c => c.name === form.name && (c.source !== "prompt" || c.sourceInfo.path !== path));
        return views.template(form, this.field, path, this.preview, conflict, session);
      }
      case "draft": return views.draft(session, !!this.editor.getText());
      case "versions": case "compare": return views[page](session);
      case "working": {
        const { started, back, label } = this.pending!;
        return views.working(label, Math.floor((performance.now() - started) / 1000), TIMEOUT_SECONDS, back === "file" ? undefined : this.modelName);
      }
      default: return views[page];
    }
  }

  render(width: number) {
    const help = this.helpReturn !== undefined;
    const view = decorate(this.display(), this.session, help, this.confirming);
    const editor = this.bodyEditor ?? (this.typing ? this.editor : undefined);
    return this.viewport.render(width, this.tui.terminal.rows, view, help ? undefined : editor, help ? "" : this.note, this.confirming);
  }

  private go(next: Page, input?: string) {
    if (this.page === "draft") this.draftOffset = this.viewport.offset;
    const restore = next === "draft" && ["compare", "versions", "edit", "rethink", "template", "overwrite"].includes(this.page);
    this.viewport.offset = restore ? this.draftOffset : 0;
    if (next === "draft") { this.bodyEditor = undefined; this.form = undefined; this.confirmation = undefined; }
    this.page = next; this.note = ""; this.confirming = false; this.helpReturn = undefined;
    if (input !== undefined) this.editor.setText(input);
    else if (next === "idea") this.editor.setText(this.session.idea);
    this.tui.requestRender();
  }
  private say(message: string) {
    this.note = plain(message).replace(/\n/g, " ");
    this.tui.requestRender();
  }
  private cancel() {
    const operation = this.pending;
    if (!operation) return;
    this.pending = undefined;
    operation.stop();
    operation.controller.abort();
    if (!this.disposed) { this.go(operation.back); this.say("已取消。"); }
  }
  private work<T>(label: string, task: (signal: AbortSignal) => Promise<T>, success: (value: T) => void) {
    const controller = new AbortController();
    const tick = setInterval(() => this.tui.requestRender(), 1000);
    const timeout = setTimeout(() => {
      controller.abort();
      failed(new Error("等待超时，请重试。"));
    }, TIMEOUT_SECONDS * 1000);
    const stop = () => { clearInterval(tick); clearTimeout(timeout); };
    const operation = { controller, back: this.page, label, started: performance.now(), stop };
    this.pending = operation;
    this.go("working");
    const finish = () => {
      if (this.pending !== operation) return false;
      stop(); this.pending = undefined;
      return true;
    };
    const failed = (error: unknown) => {
      if (!finish()) return;
      this.go(operation.back);
      this.say(error instanceof Error ? error.message : "操作失败，请重试。");
    };
    void task(controller.signal).then(value => { if (finish()) success(value); }, failed);
  }
  private generate(step: Step = {}) {
    const label = step.revision ? "修订成稿" : step.focus || this.session.focusQuestion ? "更新待确认事项"
      : step.manual ? "检查未决问题" : step.force ? "生成成稿" : step.answers ? "处理本轮回答" : "精炼想法";
    this.work(label, signal => this.session.generate(step, signal), () => {
      if (this.session.questions.length) {
        this.question = 0;
        this.batch = this.session.questions.map(() => undefined);
        this.go("question", "");
      } else {
        this.go("draft", "");
        if (step.manual) this.say("未发现新的关键问题，已更新成稿。");
      }
    });
  }

  private submit(input: string, force = false) {
    const value = plain(input).trim();
    // Pi clears the editor on submit. Retain input for cancellation and retries.
    if (!force) this.editor.setText(input);
    if (!value || value.length > MAX_INPUT) return this.say(`请输入 1–${MAX_INPUT} 字符。`);
    switch (this.page) {
      case "idea": this.session.idea = value; return this.generate({ force });
      case "rethink": return this.go("restart", value);
      case "draft": return this.generate({ revision: value });
      case "custom": case "question":
        this.saveAnswer(value);
        if (this.batch.length === 1) this.submitRound(false);
        return;
      case "focus-answer": return this.generate({ force, focus: { question: this.selectedPending, answer: value } });
      case "file": return this.work("读取本地资料", async () => {
        try { return await loadTextSource(this.ctx.cwd, value); }
        catch (error) {
          if (error instanceof Error && !("code" in error)) throw error;
          throw new Error("无法读取该文件；请检查路径和权限。");
        }
      }, source => { this.candidate = source; this.go("source"); });
    }
  }

  private showQuestion(index = this.question) {
    this.question = index;
    this.go("question", this.batch[index] ?? "");
  }
  private saveAnswer(answer: string | null) {
    this.batch[this.question] = answer;
    const next = this.batch.indexOf(undefined, this.question + 1);
    const first = this.batch.indexOf(undefined);
    this.showQuestion(next >= 0 ? next : first >= 0 ? first : this.question);
  }
  private captureOpenAnswer() {
    if (!this.openQuestion) return true;
    const value = plain(this.editor.getExpandedText()).trim();
    if (value.length > MAX_INPUT) { this.say(`最多输入 ${MAX_INPUT} 字符。`); return false; }
    this.batch[this.question] = value || (this.batch[this.question] === null ? null : undefined);
    return true;
  }
  private submitRound(force: boolean) {
    if (!this.captureOpenAnswer()) return;
    if (!force && this.batch.includes(undefined)) return this.say("请回答或跳过本轮每一题，或按 F4 直接生成草稿。");
    this.generate({ force, answers: this.batch.map(answer => answer ?? null) });
  }
  private questionInput(key: Key, data: string) {
    const count = this.batch.length;
    if (key("f5") || key("f4")) return this.submitRound(key("f4"));
    if (this.page === "overview") {
      if (/^[1-4]$/.test(data) && Number(data) <= count) this.showQuestion(Number(data) - 1);
      else if (key("f2") || key("enter")) this.showQuestion();
    } else if (key("f2") && count > 1) {
      if (this.captureOpenAnswer()) this.go("overview");
    } else if (key("tab") || key("shift+tab")) {
      if (this.captureOpenAnswer()) this.showQuestion((this.question + (key("tab") ? 1 : -1) + count) % count);
    } else if (key("f3")) this.saveAnswer(null);
    else if (key("enter") && (!this.openQuestion || (!this.editor.getText() && this.batch[this.question] === null))) this.submitRound(false);
    else if (this.openQuestion) this.editor.handleInput(data);
    else if (data === "a") this.go("custom", this.batch[this.question] ?? "");
    else if (data === "s") this.saveAnswer(null);
    else if (/^[1-3]$/.test(data)) {
      const picked = this.session.questions[this.question]?.options[Number(data) - 1];
      if (picked) this.saveAnswer(picked);
    }
  }

  private sourceRoom() {
    if (this.session.sources.length < MAX_SOURCES) return true;
    this.say(`最多导入 ${MAX_SOURCES} 条资料，先移除已有资料。`);
    return false;
  }
  private sourceInput(key: Key, data: string) {
    const { sources } = this.session;
    const direction = key("up") ? -1 : key("down") ? 1 : 0;
    if (this.page === "sources") {
      if (data === "1" && this.sourceRoom()) {
        this.choices = chatSources(this.ctx); this.choice = 0;
        if (this.choices.length) this.go("chat"); else this.say("当前分支没有可选的文字消息。");
      } else if (data === "2" && this.sourceRoom()) this.go("file", "");
      else if (sources.length && direction) {
        this.sourceIndex = (this.sourceIndex + direction + sources.length) % sources.length;
        this.go("sources");
      } else if (key("backspace") && sources.length) {
        sources.splice(this.sourceIndex, 1);
        this.sourceIndex = Math.max(0, Math.min(this.sourceIndex, sources.length - 1));
        this.go("sources");
      } else if (key("enter")) this.go(sources.length ? "selected" : "idea");
      return;
    }
    if (this.page === "chat" && direction) {
      this.choice = (this.choice + direction + this.choices.length) % this.choices.length;
      return this.go("chat");
    }
    if (!key("enter")) return;
    if (this.page === "selected") return this.go("sources");
    const source = this.page === "chat" ? this.choices[this.choice] : this.candidate;
    if (!source || !this.sourceRoom()) return;
    if (sources.some(item => item.name === source.name && item.text === source.text)) return this.say("已导入这一条资料。");
    this.sourceIndex = sources.push(source) - 1;
    this.go("sources");
  }

  private copy() {
    if (this.copying) return;
    const snapshot = this.session.markdown;
    this.copying = true;
    void copyToClipboard(snapshot).then(() => {
      if (this.disposed || this.session.markdown !== snapshot) return;
      this.session.copied = true; this.say("已提交到系统剪贴板。");
    }, () => { if (!this.disposed) this.say("剪贴板不可用，正文仍保留在窗口。"); }).finally(() => { this.copying = false; });
  }
  private fillMainEditor() {
    const { ui } = this.ctx;
    try {
      if (ui.getEditorText() !== "") return this.say("主输入框已有内容，请用 F6 复制。");
      if (this.session.markdown.includes("\t")) return this.say("含 Tab，请用 F6 复制原文，避免制表符被转为空格。");
      ui.setEditorText(this.session.markdown);
      if (ui.getEditorText() !== this.session.markdown) return this.say("未能确认填入结果，请检查主输入框。");
    } catch { return this.say("主输入框不可用，请用 F6 复制。"); }
    this.done();
  }
  private startEditor(text: string) {
    this.bodyEditor = this.createEditor();
    this.bodyEditor.focused = this.editor.focused;
    this.bodyEditor.disableSubmit = true;
    this.bodyEditor.setText(text);
  }
  private showForm(field: number) {
    this.field = field;
    this.preview = false;
    this.confirmation = undefined;
    this.startEditor(this.form![fields[field]!]);
    this.go("template");
  }
  private templateInput(key: Key, data: string) {
    const form = this.form!;
    if (this.preview) {
      if (!key("f5")) return;
      try {
        this.confirmation = saveTemplate(this.roots, form, this.confirmation);
        if (this.confirmation) return this.go("overwrite");
        const path = templatePath(this.roots, form);
        this.session.recordExport(path, form.body);
        this.go("draft");
        this.say(`已保存 /${form.name} · /reload 后使用 · ${path}`);
      } catch (error) {
        this.showForm(this.field);
        this.say(error instanceof Error ? error.message : "保存模板失败。");
      }
      return;
    }
    this.note = "";
    if (key("f2")) form.project = !form.project;
    else if (key("tab") || key("enter") || key("shift+tab")) {
      this.showForm((this.field + (key("shift+tab") ? -1 : 1) + fields.length) % fields.length);
    } else if (key("f4")) {
      this.startEditor(form.body);
      this.go("parameterize");
    } else if (key("f5")) {
      if (!validName(form.name)) return this.say("名称请用小写英文或数字，可用连字符分隔。");
      this.preview = true;
      this.bodyEditor = undefined;
      this.go("template");
    } else {
      this.bodyEditor!.handleInput(data);
      form[fields[this.field]!] = plain(this.bodyEditor!.getExpandedText()).trim();
    }
  }
  private editInput(key: Key, data: string) {
    const editor = this.bodyEditor!;
    if (key("f5")) {
      try {
        if (this.page === "parameterize") {
          const body = plain(editor.getExpandedText());
          if (!body.trim()) return this.say("模板正文不能为空。");
          this.form!.body = body;
          return this.showForm(this.field);
        }
        const changed = this.session.editBody(editor.getExpandedText());
        this.go("draft");
        this.say(changed ? "已保存正文，未调用模型。" : "正文未变更。");
      } catch (error) { this.say(error instanceof Error ? error.message : "正文保存失败。"); }
    } else if (key("enter")) editor.insertTextAtCursor("\n");
    else editor.handleInput(data);
  }
  private draftInput(key: Key, data: string) {
    if (key("shift+tab")) return this.session.canUndo ? this.go("versions") : this.say("还没有上一版。");
    if (key("tab")) return this.go("compare");
    if (key("f6")) return this.copy();
    if (!(key("f2") || key("f3") || key("f4") || key("f5") || key("f7") || key("f8"))) return this.editor.handleInput(data);
    if (this.editor.getText()) return this.say("请先提交修订，或按 Esc 清空输入。");
    if (key("f7")) this.fillMainEditor();
    else if (key("f3")) this.go("rethink", this.session.idea);
    else if (key("f5")) {
      this.form = { name: "", description: "", hint: "", body: this.session.markdown, project: false };
      this.showForm(0);
    } else if (key("f4")) {
      this.startEditor(this.session.draft!.body);
      this.go("edit");
    } else if (key("f8")) {
      if (this.session.undo()) { this.go("draft", ""); this.say("已恢复上一版。"); }
      else this.say("没有可恢复的版本。");
    } else if (this.session.draft?.pending.length) { this.pendingIndex = 0; this.go("pick-pending"); }
    else this.generate({ manual: true });
  }

  private back() {
    switch (this.page) {
      case "template": return this.preview ? this.showForm(this.field) : this.go("draft");
      case "overwrite": case "parameterize": return this.showForm(this.field);
      case "working": return this.cancel();
      case "sources": return this.go("idea");
      case "restart": return this.go("rethink");
      case "rethink": return this.go("draft", "");
      case "chat": case "file": case "selected": return this.go("sources");
      case "overview": return this.showQuestion();
      case "source": return this.go("file", this.editor.getText());
      case "custom": return this.go("question");
      case "compare": case "versions": case "edit": return this.go("draft");
      case "draft": if (this.editor.getText()) return this.go("draft", ""); break;
      case "pick-pending": case "focus-answer": case "question":
        if (this.session.draft) { this.session.cancelQuestions(); return this.go("draft", ""); }
    }
    if (this.session.draft && !this.session.preserved) this.confirming = true;
    else this.done();
  }
  private pageInput(key: Key, data: string) {
    switch (this.page) {
      case "restart":
        if (key("f5")) {
          this.session.restart(this.editor.getExpandedText());
          this.batch = []; this.question = this.pendingIndex = 0;
          this.go("idea"); this.say("已保留所选资料。确认想法后再提交。");
        }
        return;
      case "idea":
        if (key("f2")) { this.session.idea = this.editor.getExpandedText(); return this.go("sources"); }
        if (key("f4")) return this.submit(this.editor.getExpandedText(), true);
        return this.editor.handleInput(data);
      case "focus-answer":
        if (key("f4")) return this.submit(this.editor.getExpandedText(), true);
        return this.editor.handleInput(data);
      case "template": case "overwrite": return this.templateInput(key, data);
      case "draft": return this.draftInput(key, data);
      case "question": case "overview": return this.questionInput(key, data);
      case "sources": case "selected": case "chat": case "source": return this.sourceInput(key, data);
      case "pick-pending": {
        const count = this.session.draft!.pending.length;
        if (count && (key("up") || key("down"))) {
          this.pendingIndex = (this.pendingIndex + (key("up") ? count - 1 : 1)) % count;
          this.go("pick-pending");
        } else if (key("enter") && this.selectedPending) this.go("focus-answer", "");
        return;
      }
      case "compare": case "versions": if (key("tab") || key("shift+tab")) this.go("draft"); return;
      case "custom": case "file": case "rethink": return this.editor.handleInput(data);
    }
  }
  handleInput(data: string) {
    const key: Key = name => matchesKey(data, name);
    const escape = key("escape") || key("ctrl+c");
    const help = this.helpReturn !== undefined;
    if (this.viewport.tooSmall) {
      if (escape && this.page === "working") this.cancel();
      else if (escape && !this.session.draft && this.page === "idea" && !this.editor.getText()) this.done();
      return;
    }
    if (this.confirming) {
      if (key("enter") || key("escape")) return this.done();
      if (key("backspace")) this.confirming = false;
    } else if (help && (key("f1") || escape)) {
      this.viewport.offset = this.helpReturn!; this.helpReturn = undefined;
    } else if (key("f1") && this.page !== "working") {
      this.helpReturn = this.viewport.offset; this.viewport.offset = 0;
    } else if (escape) this.back();
    else if ((this.page === "edit" || this.page === "parameterize") && !help) this.editInput(key, data);
    else {
      const arrows = help || ["compare", "versions", "overview", "selected"].includes(this.page) || (this.page === "draft" && !this.editor.getText());
      const pages = Number(key("pageDown")) - Number(key("pageUp"));
      const lines = arrows ? Number(key("down")) - Number(key("up")) : 0;
      if (pages || lines) this.viewport.scroll(pages, lines);
      else if (!help && this.page !== "working") this.pageInput(key, data);
    }
    if (!this.disposed) this.tui.requestRender();
  }
}

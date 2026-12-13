import { hasParameters, type Template } from "./templates.ts";
import type { RefinerSession } from "./session.ts";
import { MAX_PAYLOAD, MAX_SOURCES, type Source } from "./workflow.ts";

export type View = { title: string; body: string; hint: string };
export type Batch = (string | null | undefined)[];
const view = (title: string, body: string, hint: string): View => ({ title, body, hint });

function sourceSummary(sources: Source[]) {
  return `资料 ${sources.length}/${MAX_SOURCES} · ${sources.reduce((n, source) => n + source.text.length, 0)} 字符`;
}

function sourceNames(sources: Source[], selected?: number) {
  return sources.map((source, i) =>
    `${i === selected ? "▶" : "•"} ${i + 1}. ${source.name} (${source.text.length} 字符)`).join("\n");
}

export function decorate(current: View, session: RefinerSession, help: boolean, confirming: boolean): View {
  if (help) return view(`快捷键 · ${current.title}`, [current.hint.split(" · ").join("\n"),
    sourceSummary(session.sources),
    `基础请求：${session.contextChars}/${MAX_PAYLOAD} 字符（JSON，不含未提交输入和系统提示词）`,
  ].join("\n\n"), "F1 / Esc 返回");
  return view(session.nearLimit ? `接近上限 · ${current.title}` : current.title, current.body,
    confirming ? "原稿未复制或保存！Enter / Esc 放弃 · Backspace 返回" : current.hint);
}

export const views = {
  idea(modelName: string, sources: Source[]) {
    return view("输入想法", `告诉我你想让 AI 做什么。只在缺少关键信息时追问。\n模型：${modelName}\n${sourceNames(sources) || "默认不带入主会话或文件。"}`,
      "Enter 智能精炼 · F4 跳过追问 · F2 添加资料 · Esc 关闭");
  },
  rethink: view("重新编辑原始想法", "不影响当前成稿，下一步确认是否重新开始。", "Enter 查看确认 · Esc 返回成稿"),
  restart(count: number, input: string) {
    return view("重新开始？", `将清空成稿、旧问答、修订和撤销记录，保留 ${count} 条资料。\n\n新想法\n${input}`, "F5 确认并回首页 · Esc 继续编辑");
  },
  sources(sources: Source[], index: number) {
    return view(sourceSummary(sources), `已选资料将随请求发送给模型。\n${sourceNames(sources, index) || "尚未导入资料。"}`,
      `1 主会话 · 2 文本文件${sources.length ? " · ↑↓ 选择 · Enter 预览 · Backspace 移除" : ""} · Esc 返回`);
  },
  selected(source: Source, index: number) {
    return view(`资料 ${index + 1} · ${source.name}`, source.text, "↑↓ 滚动 · Enter / Esc 返回");
  },
  chat(choices: Source[], index: number) {
    return view(`预览 ${index + 1}/${choices.length} — ${choices[index]?.name}`, choices[index]?.text ?? "", "↑↓ 切换消息 · PgUp/PgDn 滚动 · Enter 加入 · Esc 返回");
  },
  file: view("文本文件", "输入工作区内的 UTF-8 文本文件路径，不加引号；先预览，再决定是否加入。", "Enter 预览 · Esc 返回"),
  source(candidate?: Source) {
    return view(`预览 — ${candidate?.name}`, candidate?.text ?? "", "PgUp/PgDn 滚动 · Enter 加入 · Esc 返回");
  },
  overview({ questions }: RefinerSession, batch: Batch) {
    return view(`本轮概览 · 已答 ${batch.filter(value => typeof value === "string").length}/${batch.length}`,
      questions.map((item, i) => `${i + 1}. ${item.text}\n${batch[i] === undefined ? "○ 未答" : batch[i] === null ? "– 已跳过" : `✓ ${batch[i]}`}`).join("\n\n"),
      `1–${batch.length} 跳题 · F5 提交 · F4 出稿 · Esc 返回`);
  },
  question({ questions, focusQuestion, draft }: RefinerSession, batch: Batch, index: number) {
    const q = questions[index]!;
    const current = batch[index];
    const status = batch.map((value, i) => `${i === index ? "▶" : " "}${i + 1}${value === undefined ? "○" : value === null ? "–" : "✓"}`).join("  ");
    const choices = q.options.length === 1 ? "1" : `1–${q.options.length}`;
    const action = !q.options.length ? (batch.length === 1 ? "Enter 提交" : "Enter 保存") : `${choices} 选择 · A 自填 · Enter 提交`;
    const options = q.options.map((option, i) => `${i + 1}. ${option}${i === 0 ? "（推荐）" : ""}`).join("\n");
    return view(focusQuestion ? "依赖追问 · 最多一次" : `澄清问题 ${index + 1}/${questions.length}`,
      `${focusQuestion ? `所选事项：${focusQuestion}` : status}\n\n${q.text}\n${options}${current === undefined ? "" : `\n\n当前答复：${current ?? "跳过"}`}`,
      `${action} · F3 跳过${batch.length > 1 ? " · F2 概览 · Tab 切题 · F5 提交本轮" : ""} · F4 出稿 · Esc ${draft ? "返回" : "关闭"}`);
  },
  custom(text: string, count: number) {
    return view("自己回答", text, count === 1 ? "Enter 提交 · Esc 返回" : "Enter 保存 · Esc 返回");
  },
  "pick-pending"(items: string[], index: number) {
    return view(`选择一条待确认事项 ${index + 1}/${items.length}`, items[index] ?? "", "↑↓ 切换 · Enter 回答此项 · Esc 返回成稿");
  },
  "focus-answer"(question: string) {
    return view("回答选中事项", question, "Enter 提交 · F4 直接出稿 · Esc 取消");
  },
  edit: view("手动编辑正文", "只改正文，待确认事项和附件保持不变。", "F5 保存 · Enter 换行 · Esc 放弃编辑"),
  template(form: Template, field: number, path: string, preview: boolean, conflict: boolean, session: RefinerSession) {
    const labels = ["模板名称", "描述（可选）", "参数提示（可选）"];
    const values = [form.name, form.description, form.hint];
    const draft = session.draft!;
    return view(preview ? "预览模板" : `保存模板 · ${labels[field]}`, [
      ...labels.map((label, i) => `${!preview && i === field ? "▶ " : ""}${label}：${values[i] || "—"}`),
      `${form.project ? "当前项目（可能被 Git 跟踪）" : "全局"}：${path}`,
      conflict && "⚠ 已有同名命令，模板可能无法调用。",
      hasParameters(form.body) && "⚠ Pi 调用时会展开参数，请检查正文中的 $ 表达式。",
      (draft.pending.length || draft.attachments.length) && "原稿包含待确认事项或附件清单，请检查是否适合复用。",
      preview && `── /${form.name} ──\n${form.body}`,
    ].filter(Boolean).join("\n"), preview ? "F5 保存 · PgUp/PgDn 翻页 · Esc 返回修改" :
      "Tab / Shift+Tab 切换字段 · F2 切换范围 · F4 编辑模板正文 · F5 预览 · Esc 取消");
  },
  parameterize: view("编辑模板副本", "$1、$2 位置参数 · $@ 全部参数 · ${1:-值} 默认值。不修改原稿。", "F5 确认 · Enter 换行 · Esc 放弃编辑"),
  overwrite(path: string) {
    return view("确认覆盖？", `以下文件已存在，确认将替换其全部内容：\n${path}`, "F5 确认覆盖 · Esc 返回修改");
  },
  draft({ draft, markdown, idea, canUndo }: RefinerSession, hasInput: boolean) {
    const status = [];
    if (draft?.pending.length) status.push(`${draft.pending.length} 项待确认`);
    if (draft?.attachments.length) status.push(`${draft.attachments.length} 份资料需附带`);
    if (!status.length) status.push(markdown === idea ? "已保留原文" : "可直接使用");
    return view(status.join(" · "), markdown,
      `Enter 修订 · F4 编辑正文 · F5 保存模板 · F6 复制 · F7 填入不发送 · F2 ${draft?.pending.length ? "补答" : "澄清"}${canUndo ? " · F8 恢复上一版 · Shift+Tab 版本对照" : ""} · Tab 原文对照 · F3 重编想法 · PgUp/PgDn 翻页 · Esc ${hasInput ? "清空输入" : "关闭"}`);
  },
  versions({ previousMarkdown, markdown }: RefinerSession) {
    return view("修订前后对照", `── 上一版 ──\n${previousMarkdown}\n\n── 当前版 ──\n${markdown}`, "Shift+Tab / Esc 返回 · ↑↓ 滚动 · PgUp/PgDn 翻页");
  },
  compare({ idea, markdown, sources, draft }: RefinerSession) {
    return view("原文与成稿对照", [
      `── 原始想法 ──\n${idea}`, `── 精炼成稿 ──\n${markdown}`,
      ...(sources.length ? [`── 已选资料 ──\n${sourceNames(sources)}`] : []),
      ...(draft?.suggestions.length ? [`── 可选建议（不复制） ──\n${draft.suggestions.map(item => `• ${item}`).join("\n")}`] : []),
    ].join("\n\n"), "Tab / Esc 返回成稿 · ↑↓ 滚动 · PgUp/PgDn 翻页");
  },
  working(label: string, elapsed: number, timeout: number, modelName?: string) {
    const detail = modelName ? `当前模型：${modelName}` : "本地预览，不发送给模型。";
    return view(`${label}… ${elapsed} 秒`, elapsed < 30 ? detail : `${detail}\n等待较久，可取消后重试。${timeout} 秒超时。`, "Esc 取消");
  },
};

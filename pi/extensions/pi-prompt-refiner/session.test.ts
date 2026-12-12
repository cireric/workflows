import assert from "node:assert/strict";
import { test } from "node:test";
import { RefinerSession } from "./session.ts";
import { MAX_PAYLOAD, parseDecision, requestDecision, type Decision, type Request } from "./workflow.ts";

const signal = new AbortController().signal;
const draft = (body: string, pending: string[] = []): Decision => ({ kind: "draft", draft: { body, pending, attachments: [], suggestions: [] } });
const ask = (text: string): Decision => ({ kind: "questions", questions: [{ text, options: [] }] });

function setup(...outputs: Decision[]) {
  const requests: Request[] = [];
  const session = new RefinerSession(async request => {
    requests.push(request);
    const next = outputs.shift();
    assert.ok(next);
    return next;
  });
  session.idea = "邀请";
  return { session, requests };
}

test("two automatic rounds, then force draft without leaking unselected sources", async () => {
  const { session, requests } = setup(ask("谁？"), ask("日期？"), draft("完成"));
  await session.generate({}, signal);
  await session.generate({ answers: ["甲"] }, signal);
  await session.generate({ answers: [null] }, signal);
  assert.deepEqual(requests.map(r => r.draftOnly), [false, false, true]);
  assert.deepEqual(requests[0].sources, []);
  assert.deepEqual(requests[2].events, [{ kind: "answer", question: "谁？", answer: "甲" }, { kind: "answer", question: "日期？", answer: null }]);
});

test("version comparison does not consume undo or change the current draft", async () => {
  const { session, requests } = setup(draft("原稿", ["日期？"]));
  await session.generate({}, signal);
  const first = session.markdown;
  session.editBody("修改后");
  assert.equal(session.previousMarkdown, first);
  assert.equal(session.draft?.body, "修改后");
  assert.equal(session.undo(), true);
  assert.equal(session.previousMarkdown, undefined);
  assert.equal(requests.length, 1);
});

test("restart retains selected sources only and resets rounds, decisions and undo", async () => {
  const { session, requests } = setup(ask("谁？"), ask("日期？"), draft("旧稿"), draft("新稿"));
  session.sources.push({ name: "a.md", text: "一\n二" });
  await session.generate({}, signal);
  await session.generate({ answers: ["甲"] }, signal);
  await session.generate({ answers: [null] }, signal);
  session.editBody("手动版");
  session.copied = true;
  session.restart("公开公告");
  assert.equal(session.draft, undefined);
  assert.equal(session.copied, false);
  assert.equal(session.undo(), false);
  assert.equal(requests.length, 3);
  const size = session.contextChars;
  await session.generate({}, signal);
  assert.equal(size, JSON.stringify(requests[3]).length);
  assert.deepEqual(requests[3].events, []);
  assert.equal(requests[3].draftOnly, false);
  assert.equal(requests[3].previous, undefined);
  assert.equal(requests[3].idea, "公开公告");
  assert.equal(requests[3].sources[0].text, "一\n二");
});

test("undo restores draft, pending items, copied status and event boundary exactly once", async () => {
  const { session, requests } = setup(draft("原稿", ["谁？"]), draft("第二版"), draft("第三版"));
  await session.generate({ force: true }, signal);
  session.copied = true;
  await session.generate({ revision: "公开邀请" }, signal);
  assert.equal(session.copied, false);
  assert.equal(session.undo(), true);
  assert.equal(session.markdown, "原稿\n\n## 待确认\n\n先确认以下事项；只暂停受影响的部分。\n\n- 谁？");
  assert.equal(session.copied, true);
  assert.equal(session.undo(), false);
  await session.generate({ revision: "改日期" }, signal);
  assert.deepEqual(requests[2].events, [{ kind: "revision", text: "改日期" }]);
  assert.equal(requests[2].previous?.eventCount, 0);
});

test("focused follow-up commits both answers once; cancelling a round discards staged answers", async () => {
  const { session, requests } = setup(draft("原稿", ["日期？"]), ask("时区？"), ask("时区？"), draft("更新"));
  await session.generate({}, signal);
  const focus = { question: "日期？", answer: "明天" };
  await session.generate({ focus }, signal);
  session.cancelQuestions();
  await session.generate({ focus }, signal);
  await session.generate({ answers: ["北京时间"] }, signal);
  assert.equal(requests[3].draftOnly, true);
  assert.equal(requests[3].focusQuestion, "日期？");
  assert.equal(requests[3].events.length, 2);
  assert.equal(session.undo(), true);
  assert.deepEqual(session.draft?.pending, ["日期？"]);
});

test("failure and a late cancelled result do not overwrite the committed draft or create undo", async () => {
  const controller = new AbortController();
  let n = 0;
  const session = new RefinerSession(async () => {
    if (++n === 1) return draft("原稿");
    if (n === 2) throw new Error("offline");
    controller.abort();
    return draft("迟到");
  });
  await session.generate({}, signal);
  await assert.rejects(session.generate({ revision: "修改" }, signal), /offline/);
  await assert.rejects(session.generate({ revision: "重试" }, controller.signal), { name: "AbortError" });
  assert.equal(session.markdown, "原稿");
  assert.equal(session.undo(), false);
});

for (const action of ["edit", "undo"]) {
  test(`${action} works immediately after abort, before the late reply settles`, async () => {
    const late = Promise.withResolvers<Decision>();
    const controller = new AbortController();
    const session = new RefinerSession(async request => request.previous ? late.promise : draft("原稿"));
    await session.generate({}, signal);
    session.editBody("第二版");
    const pending = session.generate({ revision: "重写" }, controller.signal);
    assert.throws(() => session.editBody("不应保存"), /不能编辑/);
    assert.equal(session.undo(), false);
    controller.abort();
    assert.equal(action === "edit" ? session.editBody("新稿") : session.undo(), true);
    const expected = action === "edit" ? "新稿" : "原稿";
    assert.equal(session.markdown, expected);
    late.resolve(draft("迟到"));
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(session.markdown, expected);
  });
}

test("local edits preserve blockers and attachments, without an extra request", async () => {
  const { session, requests } = setup({ kind: "draft", draft: { body: "原稿", pending: ["日期？"], attachments: ["a.md"], suggestions: [] } }, draft("新稿"));
  await session.generate({}, signal);
  session.copied = true;
  assert.equal(session.editBody("本地修改"), true);
  assert.equal(requests.length, 1);
  assert.equal(session.copied, false);
  assert.match(session.markdown, /^本地修改[\s\S]*日期？[\s\S]*a\.md$/);
  assert.equal(session.editBody("本地修改"), false);
  assert.throws(() => session.editBody("  "), /正文/);
  assert.throws(() => session.editBody("文".repeat(20_001)), /正文/);
  assert.equal(session.undo(), true);
  assert.equal(session.draft?.body, "原稿");
  assert.equal(session.copied, true);
  session.editBody("本地定稿");
  await session.generate({ revision: "改标题" }, signal);
  assert.equal(requests[1].previous?.body, "本地定稿");
  assert.equal(requests[1].previous?.userEdited, true);
  assert.equal(session.undo(), true);
  assert.equal(session.draft?.body, "本地定稿");
});

test("context warning precedes hard limit; distinct instructions remain intact", async () => {
  const { session, requests } = setup(...Array.from({ length: 20 }, () => draft("稿")));
  session.idea = "想".repeat(6000);
  await session.generate({}, signal);
  assert.equal(session.nearLimit, false);
  for (let i = 0; i < 15; i++) await session.generate({ revision: `${i}${"改".repeat(5990)}` }, signal);
  assert.equal(session.nearLimit, true);
  assert.equal(requests.at(-1)?.events.length, 15);
  assert.equal(session.undo(), true);
  assert.equal(session.nearLimit, true);
});

test("a later answer replaces a skip before the next request without changing the previous boundary", async () => {
  const { session, requests } = setup(ask("谁？"), draft("邀请", ["谁？"]), draft("邀请甲"), draft("正式邀请甲"));
  await session.generate({}, signal);
  await session.generate({ answers: [null] }, signal);
  await session.generate({ focus: { question: "谁？", answer: "甲" } }, signal);
  await session.generate({ revision: "正式" }, signal);
  assert.equal(requests[3].previous?.eventCount, 1);
  assert.deepEqual(requests[3].events, [{ kind: "answer", question: "谁？", answer: "甲" }, { kind: "revision", text: "正式" }]);
});

test("oversized requests fail before model transport", async () => {
  const ctx: Parameters<typeof requestDecision>[0] = {
    model: { id: "mock", name: "mock", api: "openai-completions", provider: "mock", baseUrl: "", reasoning: false,
      input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 128000, maxTokens: 6000 },
    get modelRegistry() { return assert.fail("unexpected model call"); },
  };
  await assert.rejects(requestDecision(ctx, { idea: "x".repeat(MAX_PAYLOAD), events: [], sources: [], draftOnly: true }, signal), /请求过长/);
});

test("attachments are unique one-based references to selected sources, never model paths", () => {
  const request: Request = { idea: "分析资料", events: [], draftOnly: true, sources: [{ name: "a.md", text: "内容" }] };
  const read = (attachments: unknown[]) => parseDecision(JSON.stringify({ kind: "draft", body: "分析", pending: [], suggestions: [], attachments }), request);
  for (const bad of [0, -1, 1.5, 2, "a.md", "fake.md"]) assert.throws(() => read([bad]), /资料/);
  const result = read([1, 1]);
  assert.equal(result.kind, "draft");
  assert.deepEqual(result.draft.attachments, ["a.md"]);
  request.sources.push({ name: "a.md", text: "另一份" });
  const sameName = read([2, 1]);
  assert.equal(sameName.kind, "draft");
  assert.deepEqual(sameName.draft.attachments, ["a.md（资料 2）", "a.md（资料 1）"]);
  request.sources = [];
  assert.throws(() => read([1]), /资料/);
});

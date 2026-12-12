import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMarkdown, parseDecision, type Request } from "./workflow.ts";

const base: Request = { idea: "写邀请邮件", sources: [], events: [], draftOnly: false };
const previous = { eventCount: 0, body: "写邀请邮件", pending: ["收件人？", "日期？"], attachments: [] };
const draft = { kind: "draft", body: "写公开邀请", pending: [], attachments: [], suggestions: [] };

function result(request: Request, fields: object = {}) {
  const decision = parseDecision(JSON.stringify({ ...draft, ...fields }), request);
  assert.equal(decision.kind, "draft");
  return decision.draft;
}

test("clear idea can pass through unchanged, but not after edits", () => {
  assert.equal(result(base, { body: null }).body, base.idea);
  assert.throws(() => result({ ...base, previous }, { body: null }), /原文/);
});

test("draft-only rejects questions and malformed output", () => {
  const raw = JSON.stringify({ kind: "questions", questions: [{ text: "日期？" }] });
  assert.equal(parseDecision(raw, base).kind, "questions");
  assert.throws(() => parseDecision(raw, { ...base, draftOnly: true }), /成稿/);
  assert.throws(() => parseDecision("invalid", base), /JSON/);
});

test("revision can explicitly retire a stale question without losing unrelated blockers", () => {
  const request: Request = { ...base, previous, events: [{ kind: "revision", text: "改为公开邀请" }], draftOnly: true };
  assert.deepEqual(result(request).pending, previous.pending);
  assert.deepEqual(result(request, { resolvedPending: ["收件人？"] }).pending, ["日期？"]);
});

test("a later revision can reopen an earlier decision", () => {
  const request: Request = { ...base, previous: { ...previous, eventCount: 1, pending: [] }, draftOnly: true,
    events: [{ kind: "answer", question: "日期？", answer: "周五" }, { kind: "revision", text: "日期改为待定" }] };
  assert.deepEqual(result(request, { pending: ["日期？"] }).pending, ["日期？"]);
});

test("skips survive omission but do not return after a revision resolves them", () => {
  const request: Request = { ...base, events: [{ kind: "answer", question: "日期？", answer: null }] };
  const first = result(request);
  assert.deepEqual(first.pending, ["日期？"]);
  request.previous = { ...first, eventCount: 1 };
  request.events.push({ kind: "revision", text: "定在周五" });
  const revised = result(request, { resolvedPending: ["日期？"] });
  assert.deepEqual(revised.pending, []);
  request.previous = { ...revised, eventCount: 2 };
  assert.deepEqual(result(request).pending, []);
});

test("only an explicit revision can retire exact existing items", () => {
  assert.throws(() => result({ ...base, previous }, { resolvedPending: ["日期？"] }), /修订/);
  const request: Request = { ...base, previous, events: [{ kind: "revision", text: "不设日期" }] };
  assert.throws(() => result(request, { resolvedPending: ["未知？"] }), /修订/);
  assert.throws(() => result(request, { resolvedPending: ["日期？"], pending: ["日期？"] }), /修订/);
});

test("latest answer wins over a skip and a stale model echo", () => {
  const request: Request = { ...base, previous, events: [
    { kind: "answer", question: "日期？", answer: null },
    { kind: "answer", question: "日期？", answer: "周五" },
  ] };
  assert.deepEqual(result(request, { pending: ["日期？"] }).pending, ["收件人？"]);
});

test("manual follow-up cannot silently reopen a previously answered question", () => {
  const request: Request = { ...base, previous: { ...previous, eventCount: 1, pending: [] }, userRequestedQuestions: true,
    events: [{ kind: "answer", question: "日期？", answer: "周五" }] };
  assert.deepEqual(result(request, { pending: ["日期？"] }).pending, []);
});

test("focused clarification accepts only one new dependency", () => {
  const request = { ...base, previous, focusQuestion: "日期？" };
  const ask = (...texts: string[]) => parseDecision(JSON.stringify({ kind: "questions", questions: texts.map(text => ({ text })) }), request);
  assert.throws(() => ask("收件人？"), /重复/);
  assert.throws(() => ask("时区？", "具体时间？"), /超过/);
  assert.equal(ask("时区？").kind, "questions");
});

test("suggestions are not copied", () => {
  assert.equal(buildMarkdown(result(base, { suggestions: ["补充背景"] })), draft.body);
});

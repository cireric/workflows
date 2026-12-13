import { buildMarkdown, plain, MAX_BODY, MAX_PAYLOAD, MAX_ROUNDS, type Decision, type Draft, type Question,
  type Request, type Source, type UserEvent } from "./workflow.ts";

export type Step = { answers?: (string | null)[]; revision?: string; manual?: boolean; force?: boolean;
  focus?: { question: string; answer: string } };
type Decide = (request: Request, signal: AbortSignal) => Promise<Decision>;
type State = { events: UserEvent[]; rounds: number; draft?: Draft; markdown: string; copied: boolean; userEdited?: boolean };

function initialState(): State {
  return { events: [], rounds: 0, markdown: "", copied: false };
}

// Compact only after a successful draft. Free-form revisions and different answers may be additive.
function compact(events: UserEvent[]): UserEvent[] {
  const latest = new Map<string, string | null>();
  return events.toReversed().filter(event => {
    if (event.kind === "revision") { latest.clear(); return true; }
    const newer = latest.get(event.question);
    latest.set(event.question, event.answer);
    return newer === undefined || (event.answer !== null && newer !== event.answer);
  }).reverse();
}

export class RefinerSession {
  idea = "";
  sources: Source[] = [];
  questions: Question[] = [];
  focusQuestion?: string;
  #decide: Decide;
  #state = initialState();
  #undo?: State;
  #staged?: { events: UserEvent[]; rounds: number };
  #active?: AbortSignal;
  nearLimit = false;

  constructor(decide: Decide) { this.#decide = decide; }

  get draft() { return this.#state.draft; }
  get markdown() { return this.#state.markdown; }
  get copied() { return this.#state.copied; }
  set copied(value: boolean) { this.#state.copied = value; }
  #exports = new Map<string, string>();
  recordExport(path: string, body: string) {
    if (body === this.markdown) this.#exports.set(path, body);
    else this.#exports.delete(path);
  }
  get preserved() { return this.copied || [...this.#exports.values()].includes(this.markdown); }
  get canUndo() { return !!this.#undo; }
  get previousMarkdown() { return this.#undo?.markdown; }
  get contextChars() { return JSON.stringify(this.#request({})).length; }

  get #busy() { return this.#active?.aborted === false; }

  restart(idea: string) {
    if (this.#busy) throw new Error("请先取消当前请求。");
    this.idea = idea;
    this.#exports.clear();
    this.#state = initialState();
    this.#undo = undefined;
    this.cancelQuestions();
  }

  #request(step: Step): Request {
    const { events, rounds } = this.#staged ?? this.#state;
    const next = [...events];
    if (step.focus) next.push({ kind: "answer", ...step.focus });
    if (step.answers) {
      if (step.answers.length !== this.questions.length) throw new Error("本轮答复数量不符。");
      step.answers.forEach((answer, i) => next.push({ kind: "answer", question: this.questions[i]!.text, answer }));
    }
    if (step.revision) next.push({ kind: "revision", text: step.revision });
    const draft = this.draft;
    return {
      idea: this.idea, sources: this.sources, events: next,
      previous: draft && { body: draft.body, pending: draft.pending, attachments: draft.attachments,
        eventCount: this.#state.events.length, userEdited: this.#state.userEdited },
      draftOnly: !!(step.force || step.revision || this.focusQuestion || (!step.manual && !step.focus && rounds >= MAX_ROUNDS)),
      userRequestedQuestions: step.manual, focusQuestion: step.focus?.question ?? this.focusQuestion,
    };
  }

  #updateBudget() {
    this.nearLimit = this.contextChars >= MAX_PAYLOAD * 0.8;
  }

  cancelQuestions() {
    this.questions = [];
    this.focusQuestion = undefined;
    this.#staged = undefined;
    this.#updateBudget();
  }

  #commit(draft: Draft, events: UserEvent[], rounds: number, userEdited = false) {
    if (this.draft) this.#undo = this.#state;
    this.#state = { events, rounds, draft, markdown: buildMarkdown(draft), copied: false, userEdited };
    this.cancelQuestions();
  }

  editBody(input: string): boolean {
    const draft = this.draft;
    if (!draft || this.#busy || this.#staged) throw new Error("当前不能编辑正文。");
    const body = plain(input).trim();
    if (!body || body.length > MAX_BODY) throw new Error(`正文须为 1–${MAX_BODY} 字符。`);
    if (body === draft.body) return false;
    this.#commit({ ...draft, body }, this.#state.events, this.#state.rounds, true);
    return true;
  }

  undo(): boolean {
    if (!this.#undo || this.#busy) return false;
    this.#state = this.#undo;
    this.#undo = undefined;
    this.cancelQuestions();
    return true;
  }

  async generate(step: Step, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    if (this.#busy) throw new Error("请求仍在处理中。");
    const request = this.#request(step);
    this.#active = signal;
    try {
      const result = await this.#decide(request, signal);
      signal.throwIfAborted();
      const rounds = (this.#staged ?? this.#state).rounds;
      if (result.kind === "questions") {
        this.questions = result.questions;
        this.focusQuestion = request.focusQuestion;
        this.#staged = { events: request.events, rounds: rounds + (step.manual || step.focus ? 0 : 1) };
        this.#updateBudget();
        return;
      }
      this.#commit(result.draft, compact(request.events), rounds, this.#state.userEdited);
    } finally {
      if (this.#active === signal) this.#active = undefined;
    }
  }
}

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

// Run against the installed Pi editor without sending requests or writing the system clipboard.
test('Pi overlay: navigation, revisions, restart, cancellation and handoff', async t => {
  const cwd = mkdtempSync(join(import.meta.dirname, '.overlay-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const hooks = registerHooks({ resolve(name, context, next) {
    if (name === '@earendil-works/pi-tui' && process.env.PI_TUI_ENTRY) {
      return { shortCircuit: true, url: pathToFileURL(process.env.PI_TUI_ENTRY).href };
    }
    if (name === '@earendil-works/pi-coding-agent') {
      return { shortCircuit: true, url: `data:text/javascript,export function getAgentDir(){return ${JSON.stringify(join(cwd, 'agent'))}}` + ';export let copied;export async function copyToClipboard(text){copied=text}' };
    }
    return next(name, context);
  } });
  t.after(() => hooks.deregister());
  const { Editor, visibleWidth } = await import('@earendil-works/pi-tui');
  const clipboard = await import('@earendil-works/pi-coding-agent');
  const { default: register } = await import('./index.ts');
  const hash = createHash('sha256');
  const draft = body => ({ kind: 'draft', body, pending: [], suggestions: [], attachments: [] });
  const outputs = [{ kind: 'questions', questions: [{ text: '谁？', options: [] }, { text: '时间？', options: ['明天','后天'] }] },
    draft('FIRST'), draft('SECOND')];
  const requests = [];
  let component, handler, signal, closed = 0, renders = 0;
  const tui = { terminal: { rows: 30 }, requestRender() { renders++; } };
  const main = new Editor(tui, { borderColor: text => text, selectList: {} });
  main.setText('existing');
  register({ getCommands: () => [{ name: 'review', source: 'extension' }], registerCommand(name, command) { assert.equal(name, 'prompt-refiner'); handler = command.handler; } });
  const open = () => handler('', {
    mode: 'tui', isIdle: () => true, cwd, model: { id: 'local', provider: 'mock', maxTokens: 6000 },
    sessionManager: { getBranch: () => ['a','b','c'].map(content => ({ type: 'message', message: { role: 'user', content } })) },
    ui: { getEditorText: () => main.getExpandedText(), setEditorText(text) { main.setText(text); }, custom(build) {
      component = build(tui, { fg: (_, s) => s }, {}, () => closed++);
      component.focused = true;
    } },
    modelRegistry: { streamSimple(_, context, options) {
      signal = options.signal;
      requests.push(JSON.parse(context.messages[0].content[0].text));
      const output = outputs.shift();
      return { result: async () => ({ stopReason: 'stop', content: [{ type: 'text', text: JSON.stringify(await output) }] }) };
    } },
  });
  await open();
  t.after(() => component.dispose());
  function view(width = 125) {
    const lines = component.render(width);
    assert.ok(lines.length <= tui.terminal.rows - 2);
    for (const line of lines) assert.ok(visibleWidth(line) <= width);
    const frame = lines.join('\n');
    hash.update(frame);
    return frame;
  }
  async function send(...keys) {
    for (const key of keys) { component.handleInput(key); await setImmediate(); view(); }
    return view();
  }
  const f1='\x1bOP', f2='\x1bOQ', f3='\x1bOR', f4='\x1bOS', f5='\x1b[15~', f6='\x1b[17~', f7='\x1b[18~', f8='\x1b[19~';
  const esc='\x1b', down='\x1b[B', up='\x1b[A', enter='\r', back='\x7f', versions='\x1b[Z';
  await send('X', f2, '1', enter, '1', down, enter, '1', down, down, enter, up, enter);
  assert.match(view(), /资料 2/);
  await send(esc, back, esc, enter);
  assert.deepEqual(requests[0].sources.map(s => s.text), ['c','a']);
  assert.match(await send('Z', f2), /✓ Z/);
  assert.match(view(), /未答/);
  await send('2', '1', f2, f5);
  assert.deepEqual(requests[1].events.map(e => e.answer), ['Z','明天']);
  await send('y', enter, 'z', versions);
  assert.match(view(), /FIRST[\s\S]*SECOND/);
  await send(versions);
  assert.match(view(), /清空输入/);
  await send(esc, f8, f4, 'A', enter, 'B', f5, f6);
  assert.equal(clipboard.copied, 'FIRSTA\nB');
  await send(f8, '\t', esc, f1);
  assert.match(view(), /基础请求/);
  await send(esc, f3, 'Q', esc);
  assert.match(view(), /FIRST/);
  await send(f3, 'Y', enter);
  assert.match(view(), /重新开始/);
  await send(f5);
  assert.equal(requests.length, 3);
  t.mock.timers.enable({ apis: ['setInterval','setTimeout'] });
  const late = Promise.withResolvers();
  outputs.push(late.promise);
  await send(enter);
  assert.equal(requests[3].idea, 'XY');
  assert.deepEqual(requests[3].events, []);
  assert.equal(requests[3].sources.length, 2);
  const before = renders;
  t.mock.timers.tick(1000);
  assert.ok(renders > before);
  await send(esc);
  assert.ok(signal.aborted);
  late.resolve(draft('LATE'));
  await setImmediate();
  assert.doesNotMatch(view(), /LATE/);
  outputs.push(new Promise(() => {}));
  await send(enter);
  t.mock.timers.tick(120000);
  assert.ok(signal.aborted);
  assert.match(view(), /超时/);
  const body = Array.from({ length: 80 }, (_, i) => `行${i+1}🚀`).join('\n');
  outputs.push(draft(body));
  await send(enter);
  for (const rows of [13, 18, 30]) for (const width of [20, 40, 110]) {
    tui.terminal.rows = rows;
    component.invalidate();
    const count = view(width).match(/行\d+/g).length;
    component.handleInput('\x1b[6~');
    assert.match(view(width), new RegExp(`行${count+1}🚀`));
    component.handleInput('\x1b[5~');
    assert.match(view(width), /行1🚀/);
  }
  await send(f7);
  assert.equal(main.getExpandedText(), 'existing');
  assert.equal(closed, 0);
  main.setText('');
  await send(f7);
  assert.equal(main.getExpandedText(), body);
  assert.equal(closed, 1);
  const after = renders;
  t.mock.timers.tick(125000);
  assert.equal(renders, after);
  t.diagnostic(`Frames and requests: ${hash.copy().update(JSON.stringify(requests)).digest('hex')}`);
  component.dispose();

  await open();
  const tabbed = 'build:\n\tnpm run build';
  outputs.push(draft(tabbed));
  main.setText('');
  await send('X', enter, f7);
  assert.equal(main.getExpandedText(), '');
  assert.equal(closed, 1);
  assert.match(view(), /Tab.*F6/);
  await send(f6);
  assert.equal(clipboard.copied, tabbed);
  component.dispose();

  await open();
  outputs.push(draft('ORIGINAL'));
  await send('X', enter, f4, 'A', f5);
  const count = requests.length;
  assert.match(await send('z', f5), /先提交修订/);
  assert.match(await send(esc, f5), /模板名称/);
  assert.match(await send(f5), /名称请用/);
  await send(...'review', '\t', 'D', '\t', ...'<file>', f2, f4, '$', '1', f5);
  assert.match(await send(f5), /同名命令/);
  assert.match(await send(f5), /reload/);
  const file = join(cwd, '.pi/prompts/review.md');
  const saved = readFileSync(file, 'utf8');
  assert.match(saved, /description: "D"\nargument-hint: "<file>"\n---\nORIGINALA\$1$/);
  assert.match(await send(esc), /未复制/);
  assert.match(await send(back, f8), /ORIGINAL/);
  assert.match(await send(f5, ...'review', f2, f5, f5), /覆盖/);
  await send(esc);
  assert.equal(readFileSync(file, 'utf8'), saved);
  await send(f5, f5, f5);
  assert.match(readFileSync(file, 'utf8'), /\nORIGINAL$/);
  await send(esc);
  assert.equal(closed, 2);
  assert.equal(requests.length, count);
  assert.equal(main.getExpandedText(), '');
  component.dispose();

  await open();
  const inFlight = Promise.withResolvers();
  outputs.push(inFlight.promise);
  component.handleInput('X');
  component.handleInput(enter);
  await setImmediate();
  assert.equal(signal.aborted, false);
  component.dispose();
  assert.equal(signal.aborted, true);
  const disposed = renders;
  inFlight.resolve(draft('DISPOSED'));
  await setImmediate();
  t.mock.timers.tick(125000);
  assert.equal(renders, disposed);
});

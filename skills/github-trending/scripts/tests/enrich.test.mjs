import test from 'node:test';
import assert from 'node:assert/strict';
import { enrichRepos } from '../lib/enrich.mjs';

const noSleep = async () => {};

const ok = (data) => ({
  status: 200,
  json: async () => ({ data }),
  text: async () => JSON.stringify({ data }),
});

const repo = (i, over = {}) => ({
  stargazers: { totalCount: 100 + i },
  forks: { totalCount: 10 + i },
  createdAt: '2025-03-04T05:06:07Z',
  primaryLanguage: { name: 'Go' },
  licenseInfo: { spdxId: 'MIT' },
  issues: { totalCount: i },
  repositoryTopics: { nodes: [{ topic: { name: 'cli' } }] },
  owner: { __typename: 'User' },
  ...over,
});

test('无 token：整批标错，不抛异常，调用方据此保留行', async () => {
  const m = await enrichRepos(['a/b', 'c/d'], { token: '' });
  assert.equal(m.size, 2);
  assert.match(m.get('a/b').error, /GH_TOKEN missing/);
  assert.match(m.get('c/d').error, /GH_TOKEN missing/);
});

test('空输入直接返回空 Map，不发请求', async () => {
  let called = false;
  const m = await enrichRepos([], { token: 't', fetchImpl: async () => { called = true; } });
  assert.equal(m.size, 0);
  assert.equal(called, false);
});

test('批量补全：一次 GraphQL 拿全部字段，created_at 截到日期', async () => {
  const m = await enrichRepos(['a/b', 'c/d'], {
    token: 't',
    fetchImpl: async () => ok({ r0: repo(0), r1: repo(1) }),
  });
  assert.equal(m.get('a/b').stars_total, 100);
  assert.equal(m.get('a/b').created_at, '2025-03-04');
  assert.deepEqual(m.get('a/b').topics, ['cli']);
  assert.equal(m.get('a/b').license, 'MIT');
  assert.equal(m.get('a/b').owner_type, 'User');
  assert.equal(m.get('c/d').stars_total, 101);
});

test('单个仓库缺失（私有/改名）：只标该条，其余照常返回', async () => {
  const m = await enrichRepos(['a/b', 'gone/repo'], {
    token: 't',
    fetchImpl: async () => ok({ r0: repo(0), r1: null }),
  });
  assert.equal(m.get('a/b').stars_total, 100);
  assert.match(m.get('gone/repo').error, /not found or private/);
});

test('401/403 是致命错误：不重试，整批标错', async () => {
  let calls = 0;
  const m = await enrichRepos(['a/b'], {
    token: 'bad',
    sleepImpl: noSleep,
    fetchImpl: async () => {
      calls++;
      return { status: 401, text: async () => 'Bad credentials', json: async () => ({}) };
    },
  });
  assert.equal(calls, 1);
  assert.match(m.get('a/b').error, /http 401/);
});

test('5xx 重试 3 次后整批标错，错误里保留最后一次状态', async () => {
  let calls = 0;
  const m = await enrichRepos(['a/b'], {
    token: 't',
    sleepImpl: noSleep,
    fetchImpl: async () => {
      calls++;
      return { status: 502, json: async () => ({ message: 'bad gateway' }), text: async () => 'bad gateway' };
    },
  });
  assert.equal(calls, 3);
  assert.match(m.get('a/b').error, /http 502/);
});

test('网络异常同样重试，3 次后标错', async () => {
  let calls = 0;
  const m = await enrichRepos(['a/b'], {
    token: 't',
    sleepImpl: noSleep,
    fetchImpl: async () => { calls++; throw new Error('ETIMEDOUT'); },
  });
  assert.equal(calls, 3);
  assert.match(m.get('a/b').error, /ETIMEDOUT/);
});

test('查询串按仓库顺序编号 r0/r1，含 owner/name', async () => {
  let body;
  await enrichRepos(['foo/bar'], {
    token: 't',
    fetchImpl: async (url, init) => { body = JSON.parse(init.body).query; return ok({ r0: repo(0) }); },
  });
  assert.match(body, /r0: repository\(owner: "foo", name: "bar"\)/);
});

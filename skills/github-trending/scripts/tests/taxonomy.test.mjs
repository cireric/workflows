import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, detectNoise } from '../lib/taxonomy.mjs';

test('分类：AI agent 技能包', () => {
  assert.equal(classify({ repo: 'obra/superpowers', description: 'An agentic skills framework & software development methodology' }), 'ai-agent');
});

test('分类：基础设施靠仓库名命中有优势', () => {
  assert.equal(classify({ repo: 'nginx/nginx', description: 'The official NGINX Open Source repository.' }), 'infra');
});

test('分类：CLI 工具不被 client 误命中', () => {
  assert.equal(classify({ repo: 'acme/client-config', description: 'A tiny HTTP client library' }), 'other');
  assert.equal(classify({ repo: 'acme/tool', description: 'A CLI for deployments' }), 'devtool');
});

test('分类：无关键词归 other', () => {
  assert.equal(classify({ repo: 'a/b', description: 'nothing to see here' }), 'other');
});

test('噪音：awesome 仓库名', () => {
  assert.deepEqual(detectNoise({ repo: 'sindresorhus/awesome', description: 'Curated list of awesome things' }), {
    is_noise: true,
    noise_reason: 'awesome-list',
  });
});

test('噪音：教程/路线图描述', () => {
  assert.equal(detectNoise({ repo: 'a/learn-x', description: '学习路线：30 天入门' }).is_noise, true);
  assert.equal(detectNoise({ repo: 'a/b', description: 'A database engine in Rust' }).is_noise, false);
});

// 主题词表 v1（2026-12-02）。改词表要改版本号并在报告里注明，否则跨周不可比。
export const TAXONOMY_VERSION = 'v1';

export const CATEGORIES = [
  {
    id: 'ai-agent',
    label: 'AI Agent',
    kw: ['agent', 'agents', 'agentic', 'autonomous', 'mcp', 'tool-use', 'tool calling', 'multi-agent', 'workflow automation', 'claude code', 'skill bundle', 'skills framework', 'subagent'],
  },
  {
    id: 'ai-model',
    label: '模型与训练',
    kw: ['llm', 'inference', 'diffusion', 'fine-tuning', 'finetune', 'transformer', 'cuda', 'quantization', 'embedding', 'pretraining', 'model weights', 'gguf'],
  },
  {
    id: 'ai-app',
    label: 'AI 应用',
    kw: ['rag', 'chatbot', 'image generation', 'text-to-speech', 'voice clone', 'video generation', 'prompt engineering', 'ai assistant', 'copilot', 'ocr'],
  },
  {
    id: 'devtool',
    label: '开发工具',
    kw: ['cli', 'linter', 'formatter', 'bundler', 'debugger', 'editor', 'plugin', 'vscode', 'terminal', 'shell', 'code review', 'devtool', 'developer tool', 'downloader'],
  },
  {
    id: 'infra',
    label: '基础设施',
    kw: ['kubernetes', 'k8s', 'docker', 'terraform', 'proxy', 'serverless', 'observability', 'monitoring', 'load balancer', 'gateway', 'reverse proxy', 'ci/cd', 'nginx', 'web server', 'self-hosted'],
  },
  {
    id: 'data',
    label: '数据',
    kw: ['database', 'sql', 'olap', 'etl', 'streaming', 'vector database', 'analytics', 'postgres', 'sqlite', 'data pipeline', 'query engine'],
  },
  {
    id: 'web',
    label: 'Web 前端',
    kw: ['react', 'vue', 'svelte', 'nextjs', 'frontend', 'css', 'tailwind', 'ssr', 'ui library', 'component library', 'web framework', 'knowledge base', 'notion'],
  },
  {
    id: 'runtime',
    label: '语言与运行时',
    kw: ['compiler', 'interpreter', 'package manager', 'wasm', 'webassembly', 'jvm', 'runtime', 'transpiler', 'language server', 'type checker'],
  },
  {
    id: 'systems',
    label: '系统',
    kw: ['kernel', 'operating system', 'emulator', 'driver', 'embedded', 'file system', 'firmware', 'hypervisor', 'bootloader', 'low-level'],
  },
  {
    id: 'security',
    label: '安全',
    kw: ['cve', 'pentest', 'penetration', 'encryption', 'authentication', 'sandbox', 'vulnerability', 'red team', 'exploit', 'malware', 'bug bounty'],
  },
  {
    id: 'mobile',
    label: '移动端',
    kw: ['ios', 'android', 'flutter', 'react native', 'swiftui', 'kotlin', 'mobile app', 'app store', 'jailbreak', 'tweak'],
  },
  {
    id: 'learning',
    label: '学习资源',
    kw: ['awesome', 'tutorial', 'course', 'roadmap', 'book', 'guide', 'curated list', 'cheat sheet', 'interview'],
  },
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = new Map();
function hit(text, kw) {
  const key = kw;
  let re = cache.get(key);
  if (!re) {
    // ASCII 关键词加词边界，避免 cli 命中 client；中文关键词直接子串匹配
    re = /^[\x00-\x7f]+$/.test(kw)
      ? new RegExp(`(^|[^a-z0-9])${esc(kw)}([^a-z0-9]|$)`)
      : new RegExp(esc(kw));
    cache.set(key, re);
  }
  return re.test(text);
}

/** 分类：仓库名 ×3、topics ×2、描述 ×1，最高分胜出；全不中归 other。 */
export function classify({ repo = '', description = '', topics = [] } = {}) {
  const fields = [
    { text: String(repo).toLowerCase(), weight: 3 },
    { text: (topics || []).join(' ').toLowerCase(), weight: 2 },
    { text: String(description || '').toLowerCase(), weight: 1 },
  ];
  let best = { id: 'other', score: 0 };
  for (const cat of CATEGORIES) {
    let score = 0;
    for (const f of fields) {
      for (const kw of cat.kw) if (hit(f.text, kw)) score += f.weight;
    }
    if (score > best.score) best = { id: cat.id, score };
  }
  return best.id;
}

const NOISE_DESC = [
  /curated list/i,
  /awesome[- ]list/i,
  /cheat ?sheet/i,
  /interview questions?/i,
  /(100|30|60) days? of/i,
  /roadmap/i,
  /学习路线/,
  /面试题?/,
  /教程/,
];

/** 噪音打标：只打标不删行。 */
export function detectNoise({ repo = '', description = '', topics = [] } = {}) {
  const name = String(repo).toLowerCase().split('/')[1] || '';
  const top = (topics || []).map((t) => String(t).toLowerCase());
  if (name === 'awesome' || name.startsWith('awesome-') || name.endsWith('-awesome')) {
    return { is_noise: true, noise_reason: 'awesome-list' };
  }
  if (top.includes('awesome') || top.includes('awesome-list') || top.includes('curated-list')) {
    return { is_noise: true, noise_reason: 'awesome-list' };
  }
  for (const re of NOISE_DESC) {
    if (re.test(description)) return { is_noise: true, noise_reason: 'tutorial-list' };
  }
  return { is_noise: false, noise_reason: null };
}

export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

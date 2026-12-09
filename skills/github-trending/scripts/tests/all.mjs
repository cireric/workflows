// 单进程跑全部测试：本沙箱禁止 node 生成子进程，`node --test <dir>` 会 spawn 失败。
// 用法: node tests/all.mjs
import './parse.test.mjs';
import './taxonomy.test.mjs';
import './store.test.mjs';
import './metrics.test.mjs';
import './signals.test.mjs';
import './render.test.mjs';
import './collect.test.mjs';
import './analyze.test.mjs';
import './invoked.test.mjs';
import './fetch.test.mjs';
import './enrich.test.mjs';
import './repair.test.mjs';
import './query.test.mjs';

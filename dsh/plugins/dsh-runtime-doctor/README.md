# DSH Runtime Doctor

本地测试版：一个 DSH bundle，三个只读模型工具。

> 状态：`plugins/` 下的本地插件，**不发布 npm**；达到可用性后再考虑 GitHub。
> `/doctor` 命令属于 P2，本 MVP 不包含。报告不落盘，只返回工具结果。
> 完整规格：[docs/specs/2026-11-05-dsh-runtime-doctor-research-spec.md](docs/specs/2026-11-05-dsh-runtime-doctor-research-spec.md)

## 工具

| 工具 | 作用 |
|---|---|
| `plugin_check` | 检查插件仓库：manifest、`dsh.bundle.patch`、patch 行、构建陷阱、0.2 兼容性、Profile Bundle 安装文档 |
| `security_audit` | 只读审计 `$DSH_HOME`：profile 配置、凭据元数据、插件来源、会话结构、网络暴露面、日志秘密、skills 结构、MCP client 配置 |
| `session_health` | 诊断 `$DSH_HOME/sessions`：v3/v4 zstd 会话、torn、损坏、空会话、stray 文件 |

三个工具共享 `src/core/`：路径围栏、脱敏、预算、报告判定、zstd 帧扫描、0.2 兼容性判断。

## MVP 实现范围

已实现：

- `plugin_check`：package manifest、`dsh.bundle.patch`（string/string[]）、patch insert 行/重复 id/core row、入口与 `files`、peer/`engines.dsh` 兼容性、TypeScript 构建陷阱基础项、Profile Bundle 安装文档。
- `security_audit`：`$DSH_HOME` + `profiles/*` 的 0.2 配置扫描（含 `cordis.patch.yml`、`settings.yaml.imported`、`compatibility.json`、`pnpm-workspace.yaml`）、凭据元数据、插件来源/安装脚本/官方 scope、会话结构、网络配置、`logs/` 秘密扫描、`skills/SKILL.md` frontmatter/重名/脚本能力扫描、MCP client stdio/remote/headers 扫描。
- `session_health`：v3/v4 `session.v*.jsonl.zstd`、`.jsonl`、stray 文件、torn/空/保留位/单帧过大、deep 事件统计。

暂缓（按规格 P2/后续）：

- `plugin_check` 的 `tsconfig.extends` 解析、`lib-layout`/`types-path`/`implicit-node-types` 等更细构建规则。
- `security_audit` 的 hooks、逐文件 Windows ACL、可选 `pluginManager` 权威 inventory；skills 已覆盖 frontmatter/重名/脚本能力，logs 已覆盖秘密扫描，MCP client 行已覆盖命令/URL/headers。
- `session_health` 使用 `sessionPersistence.open()` 的完整事件校验（当前 deep 使用 `node:zlib` 逐帧解码）。
- `/doctor` 命令。
- hub 收录检查（已决定移除）。

## 安全模型

- **只读**：不写文件、不建目录、不删除、不修改 mtime。
- **零子进程、零网络**：不执行 `gh`/`git`，不探测端口，不连接远程。
- **路径围栏**：`lstat → realpath → containment`；拒绝 symlink/junction；模型参数不能扩大配置的根。
- **脱敏**：秘密只输出类型、长度、进程内 HMAC fingerprint、路径、行号；不输出完整值。
- **诚实覆盖**：`skipped`/`error` 不计 pass；critical 规则平台性跳过时 `coverageVerdict=incomplete`。

## 构建与本地安装

插件是纯 ESM；运行时只依赖 DSH 自带的 `@deepseek-ai/schemastery`（用于 `Config` schema），`npm run build` 把源码复制成自包含的 `lib/`：

```sh
cd plugins/dsh-runtime-doctor
npm install
npm run build
# 生成：
# lib/index.js
# lib/index.d.ts
# lib/src/core/*.js
# lib/src/tools/*.js
```

`package.json` 的 `main`/`types`/`exports` 指向 `lib/`，`files` 只打包 `lib` 与 patch/文档。`prepare`/`prepack` 会自动执行构建，因此从源码 tarball 或 GitHub 安装时不需要手动构建。修改 `index.js`/`src/` 后记得重新运行 `npm run build`，否则 profile 仍会加载旧 `lib/`。

## 安装（隔离 profile 测试）

从工作区运行本地 DSH CLI：

```sh
node D:/Project/source/__TEST__/deepseek-harness/apps/cli/lib/bin.js \
  plugin --profile doctor-test add \
  D:/Project/source/__TEST__/default/plugins/dsh-runtime-doctor
```

等价的标准写法（保证 `plugin_check` 能识别安装示例）：

```sh
dsh plugin --profile doctor-test add D:/Project/source/__TEST__/default/plugins/dsh-runtime-doctor
```

验证层：

```sh
node D:/Project/source/__TEST__/deepseek-harness/apps/cli/lib/bin.js \
  --profile doctor-test --dump-config
```

应出现 `tool-runtime-doctor` 行。启动：

```sh
node D:/Project/source/__TEST__/deepseek-harness/apps/cli/lib/bin.js \
  --profile doctor-test
```

## 配置

`cordis.patch.yml` 的 `config` 支持：

| 字段 | 默认 | 说明 |
|---|---|---|
| `domains` | `[plugin-check, security, session-health]` | 要注册的工具；空数组表示不注册任何工具 |
| `pluginCheckRoots` | agent 工作目录 | `plugin_check` 允许检查的仓库根；模型传入的 path 必须落在其中 |
| `allowedRoots` | `[]` | `security_audit` 额外允许的根（仅管理员配置） |
| `allowedEndpoints` | `[]` | 外部 endpoint allowlist（`scheme://host:port` 精确匹配） |
| `includeSourceScan` | `false` | 插件源码能力静态扫描（更慢） |
| `detail` | `standard` | `summary`/`standard`/`full`；`security_audit` 默认 `summary` |
| `strict` | `false` | medium finding 也判 fail |
| `sessionDeep` | `false` | `session_health` 解码事件统计 |
| `maxFiles` | `2000` | 单次扫描文件上限 |
| `maxBytes` | `67108864` | 单文件读取上限（64 MiB） |
| `maxFindings` | `500` | 单报告 findings 上限 |

## 验证状态

- `npm test`：10 个 core/工具测试 + 1 个 build smoke 通过。
- `npm run check`：12 个 `lib`/脚本/测试文件语法检查通过。
- `plugin_check` 自检：`pass`，20/20 checks。
- tarball：`npm pack` 后在隔离 profile 安装成功，`@deepseek-ai/schemastery` 依赖落盘，`--dump-config` 可见插件行。
- mock model E2E：headless profile 通过本地 Anthropic Messages mock 依次调用 `plugin_check`、`security_audit`、`session_health`，三次 tool result 均回传。
- 真实模型调用仍未验证（隔离 profile 无真实 API key）。

## 测试

```sh
cd plugins/dsh-runtime-doctor
npm test
npm run check
```

`npm test` 先执行 `npm run build`，再运行 `tests/core.test.js` 与 `tests/build.test.js`（Node 内置 test runner，进程内执行，避免测试沙箱的 spawn 限制）。

`lib/` 是 `npm run build` 生成的构建产物（来源：根目录 `index.js` + `index.d.ts` + `src/`），不要直接编辑。

## 已知边界

- Windows ACL 没有零副作用读取接口：权限类检查输出 `skipped(platform)`，不伪造 `complete`。
- `plugin_check` 不做 hub 收录检查（已按规格移除，避免 `gh` 子进程）。
- `security_audit` 不启动 MCP server、不探测端口、不解析会话正文；MCP 仅扫描 client 配置行，hooks 尚未扫描，其余为配置/文件结构级检查。
- `session_health` 的深度分析依赖 `node:zlib` 的 zstd 能力；失败时明确降级，不把损坏伪装成健康。
- 本插件不是 DSH 官方包；`@omdsh-dev/` 为第三方 scope。

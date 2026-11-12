# DSH 运维插件三项目调研、规格与整合可行性

> 调研时间：2026-11-05
> 状态：**规格定稿（2026-11-05）；MVP 已落盘 `plugins/dsh-runtime-doctor`，暂不发布 npm、不做 `/doctor`**
> 基线：DSH `0.2.1-rc.5`（本地 checkout `deepseek-harness`，tag `dsh-v0.2.1-rc.5`，HEAD `b830ec950faba0a46dda564be3e2d854afed94f1`）
> 运行环境：Windows 11 / Git Bash / Node `24.19.0`
> 源码：`clones/dsh-plugin-check`、`clones/dsh-security-audit`、`clones/dsh-session-health`（均从 GitHub `omdsh-dev` 拉取，只读）

## 0. 结论（TL;DR）

1. 三个项目是同一类「只读诊断工具」的三个切面：**插件仓库合规检查**、**本机运行时安全审计**、**会话文件完整性诊断**。功能互补，重叠在路径围栏、预算、脱敏和报告判定。
2. 三者都停在 0.1.5 周期：最后提交均为 2026-09-10，`peerDependencies` 要求 `@deepseek-ai/dsh-tools` / `@deepseek-ai/dsh-invariants` `<0.2.0`。用 0.2.1-rc.5 的 `evaluatePluginCompatibility` 实测，三个包全部不通过，安装预检会拒绝、profile 加载会跳过对应 bundle。
3. 0.2 有两处硬迁移，旧工具的逻辑已经失效：
   - 配置从 `$DSH_HOME/settings.yaml` 迁入 active profile 的 `cordis.patch.yml`，旧文件被改名为 `settings.yaml.imported`；`security_audit` 仍按 `settings.yaml` 扫描，且显式跳过 `cordis.patch.yml`，主配置基本漏扫。
   - 会话文件从 `session.jsonl.zstd` 变为 `session.v4.jsonl.zstd`（v3 仍存在，读取时迁移）；`session_health` 只认旧名。本机实测 118 个 v4 + 19 个 v3 + 1 个旧名文件，旧枚举器只识别 1 个。
4. 建议整合为**一个 bundle 包 + 共享 core + 三个模型工具**（`plugin_check`、`security_audit`、`session_health`），而不是一个巨型 action 工具。一个包满足「一个插件」；三个工具保证模型选择准确、权限边界清晰、可独立关闭。
5. 可行性：**高**，但不是复制粘贴。共享基础设施可复用约 35–45%；领域规则和 0.2 适配需要重写/重标定。预计最小可用 7–9 人日，完成 0.2 补全与测试 13–18 人日。
6. 不建议保留旧包名 `@deepseek-ai/dsh-security-audit` / `@deepseek-ai/dsh-session-health`：第三方包占用官方 scope，本身是供应链风险，也会让「安全审计工具」成为仿冒官方的样本。统一使用 `@omdsh-dev/dsh-runtime-doctor`。
7. 迁移顺序建议：**session-health（最小、能最快验证 v4）→ plugin-check（规则最多但无敏感数据）→ security-audit（最敏感、规则最重）→ 统一报告与 `/doctor` 命令**。不要先做三合一再补规则。

### 0.1 已对齐决策（2026-11-05）

| 决策项 | 选择 |
|---|---|
| 交付阶段 | 规格定稿 + MVP 已落盘 `plugins/dsh-runtime-doctor` |
| 包形态 | 一个包 + 一个插件行 + 三个工具 |
| 默认能力 | 三个域全开（`plugin-check` / `security` / `session-health`） |
| 兼容范围 | `0.2.1-rc.5 ≤ dsh < 0.3.0` |
| Hub 检查 | **移除**；统一插件保持零子进程、零网络 |
| 包名 | `@omdsh-dev/dsh-runtime-doctor` |
| 默认输出 | `security_audit` 用 `summary`；`plugin_check`/`session_health` 用 `standard` |
| 分发 | 先放 `plugins/` 本地测试；暂不 npm 发布；GitHub 后议 |
| 报告落盘 | 不落盘，只返回工具结果 |
| `/doctor` | P2，不进入 MVP |

> 后文的旧项目分析仍保留 Hub 检查的历史实现，用于说明「为什么移除」；统一插件规格不再包含 Hub 两项 code。

### 0.2 非阻塞待确认项（可默认）

| 项 | 默认假设 |
|---|---|
| 分发方式 | 已确认：先放 `plugins/` 本地测试；暂不 npm 发布；GitHub 后议 |
| `/doctor` 命令 | 已确认：P2，不进入 MVP |
| 既有本地技能 | 与插件并存，不删除；用户后续处理 |
| 报告持久化 | 已确认：不写文件，只返回工具结果；保持只读承诺 |

## 1. 调研基线与方法

### 1.1 仓库元数据

| 项目 | 包名 | 版本 | 创建 | 最后 push | Stars | License | `src` TS 行数 | 测试文件 / `it` 数 |
|---|---|---|---|---:|---:|---|---:|---:|
| dsh-plugin-check | `@omdsh-dev/dsh-plugin-check` | 0.1.0 | 2026-08-08 | 2026-09-10 | 26 | MIT | 1,625 | 8 / 84 |
| dsh-security-audit | `@deepseek-ai/dsh-security-audit` | 0.0.1 | 2026-08-10 | 2026-09-10 | 17 | MIT | 3,374 | 9 / 112 |
| dsh-session-health | `@deepseek-ai/dsh-session-health` | 0.0.1 | 2026-08-08 | 2026-09-10 | 9 | MIT | 749 | 5 / 31 |

三个仓库都是 `private: true`，没有 npm release/tag；安装方式实际是 GitHub 仓库或 `npm pack` tarball。README 都声明「已验证 DSH 0.1.5-rc.1」，没有 0.2 的验证记录。

### 1.2 方法

- 通读三个仓库全部 `src/*.ts`、`tests/*.ts`、`package.json`、`cordis.patch.yml`、README。
- 对 `dsh-security-audit` 的 35 条规则、`dsh-plugin-check` 的 41 个 issue code、`dsh-session-health` 的 15 个 issue code 做逐项核对。
- 用 Node 24 直接运行 `dsh-session-health/lib/*.js` 对真实 `~/.dsh/sessions` 做枚举与帧扫描探针。
- 用 DSH 0.2.1-rc.5 的 `evaluatePluginCompatibility` 对三个 `package.json` 实测兼容性。
- 对照 DSH checkout 的以下源码：`packages/boot/app-boot/src/plugin-compatibility.ts`、`packages/boot/app-boot/src/profile-compatibility.ts`、`packages/util/package-manifest/src/types.ts`、`packages/session/session-persistence/src/index.ts`、`packages/session/session-persistence-jsonl/src/{format,zstd,index}.ts`、`packages/core/session/src/{types,repair}.ts`、`packages/core/tools/src/{index,schema}.ts`、`packages/host/webserver/src/index.ts`。

### 1.3 证据等级

- **代码事实**：直接来自源码/测试/版本文件，标文件:行号。
- **实测事实**：本次在 Windows/Node 24 上运行得到的结果，标命令或输出。
- **推断**：基于代码结构的影响判断，明确写「推断」。
- **未验证**：没有在干净安装环境跑通的测试/行为，会直接标注，不把 README 声明当证据。

### 1.4 验证状态（本次实际做到哪一步）

| 项目 | 验证状态 |
|---|---|
| DSH 0.2 兼容门禁 | **已实测**：用 `evaluatePluginCompatibility` 对三个 `package.json` 调用，三个均返回 unmet requirements（见附录 A） |
| session-health 文件发现/帧扫描 | **已实测**：用编译后的 `lib/files.js`/`lib/zstd-scan.js` 对真实 `~/.dsh/sessions` 运行；枚举 1/138，单文件帧扫描 40 帧成功（见附录 C） |
| plugin-check 测试 | **未完成干净复跑**：仓库未安装 devDependencies；子代理运行结果为 56/84 通过、2 个 suite 因缺 `@deepseek-ai/dsh-tools` 失败。结论以源码审阅为主，测试数字按代码计数 |
| security-audit 测试 | **未运行**：仓库无 `node_modules`；112 个 `it` 为代码计数，未在干净环境复跑 |
| session-health 测试 | **未运行 vitest**：仓库无 `node_modules`；31 个 `it` 为代码计数；仅做上述 Node 探针 |
| DSH 源码核对 | **已核对**：0.2.1-rc.5 checkout 的兼容门禁、profile 布局、session 格式、工具 API、webserver 配置（见附录 B） |

> 本报告是调研与规格文档，不是已实现的插件；所有「建议」「规格」均未落盘为代码。

### 1.5 与既有结论的关系

本工作区已有两份 2026-11-05 的文档：

- `d22dc9a0-8f45-4d84-9d3d-d71c043b4bce`：结论是 `dsh-plugin-check` / `dsh-security-audit` 停在 0.1.5，不适合继续安装，建议沉淀为 `dsh-plugin-hygiene` 技能。
- `efce6d89-81bc-4bb5-86e8-78febd6ff4dc`：已落盘 `dsh-plugin-check` 与 `dsh-runtime-doctor` 两个本地技能，替代旧插件方案。

本报告不推翻这些事实判断：**旧插件原样安装仍然不可用**。差别在于目标不同：

- 只要「本机自用、模型按需检查」→ 现有技能成本最低，继续维护技能即可。
- 要「可安装、可分发、模型工具常驻、批量扫描、统一报告」→ 需要按本规格重写为一个 bundle；这不是把旧插件改个版本号，而是 0.2 适配 + 规则重标定 + 安全边界重做。
- 两者可以并存：技能保留为轻量入口，插件作为团队分发/CI 门禁形态。

## 2. dsh-plugin-check

### 2.1 定位与痛点

**定位**：面向 DSH 插件作者、组织插件维护者和 CI/模型门禁的插件仓库健康检查器。注册 `plugin_check` 工具，`check` 单仓库、`scan` 父目录批量、`schema` 输出规则矩阵（`src/index.ts:241-269`）。

**要解决的痛点**：

- 插件作者反复踩同一批构建坑：`tsconfig` 三件套（`allowImportingTsExtensions` / `rewriteRelativeImportExtensions` / `types:["node"]`）、ESM `.js` 后缀、`lib/` 残留 `.ts` 导入、`main/types` 路径不一致，运行时直接崩。
- `cordis.patch.yml` 的 `id/name/config` 语义容易写错：重复 row id、patch name 与包名不一致、使用官方核心 row id、缺少标准 Profile Bundle 安装示例。
- 社区仓库形态不一：registry 原生插件、skill、collection、bundle、tool-bundle、infra/多包仓库；不能拿 TypeScript 工具模板一刀切。
- hub 收录状态（旧功能；统一插件**移除**，不保留 `gh`/`git` 子进程与网络访问）。

### 2.2 工具契约

| 项 | 内容 |
|---|---|
| 工具名 | `plugin_check` |
| 注入 | `inject: ['tools']` |
| 参数 | `action: 'check' \| 'scan' \| 'schema'`（必填）；`path?: string`（默认 `process.cwd()`）；`strict?: boolean` |
| 输出 schema | `{ type: 'string' }`，`execute` 返回 `JSON.stringify(report)`（`src/index.ts:263-266`） |
| 超时 | `timeoutMs: 5000`（`src/index.ts:268`） |
| 安全 | 只读；旧实现会执行 `gh` / `git` 子进程（见 2.6）；统一插件移除 |

`check` 返回 `RepoReport`：

```ts
{
  repo: string; path: string; kind: RepoKind;
  verdict: 'pass' | 'warn' | 'fail';
  errors: { code: string; detail: string }[];
  warnings: { code: string; detail: string }[];
  skipped: string[];
  checks: { total: number; passed: number; failed: number; warned: number; skipped: number };
  suggestions: string[];
}
```

`scan` 返回 `{ root, scanned, reports: RepoReport[] }`；`schema` 返回 `CHECK_SCHEMA` 的 `{ code, severity, description, appliesTo }[]`。

### 2.3 形态识别与检查矩阵

`detectKind` 顺序（`src/form.ts:52-94`）：

1. `registry`：有 `dsh.plugin.json` 且没有「非空 string 的 `dsh.bundle.patch`」。
2. `skill`：根 `SKILL.md` 且无 `package.json`，或无 `package.json` 的 `skills/*/SKILL.md`。
3. `collection`：`catalog.json` 含 `collection` string 或 `plugins` array。
4. `infra`：有 `package.json`、无有效 bundle 声明、`main` 缺失/空。
5. `tool-bundle`：`src` 文本中出现 `@deepseek-ai/dsh-tools` 任意引入形式。
6. `bundle`：其余有 `package.json` 者。
7. `unknown`：无法识别。

> 注意：注释说 collection 在双协议时优先，但代码先返回 registry；带 `package.json` 的 SKILL.md 仓库可能被判 bundle；`.tsx` 工具插件可能误判。详见 2.5。

固定检查项（旧实现，含 Hub；统一插件移除 Hub 两项后相应形态各减 2）：

| kind | `checks.total` | 适用检查 |
|---|---:|---|
| registry | 10 | 8 个 registry 契约 + 2 个 hub（统一插件：8） |
| skill | 2 | 仅 hub（另有 schema 外 `malformed-skill`；统一插件：0，另加正式 skill 检查） |
| collection | 4 | 2 个安装文档 + 2 个 hub（统一插件：2） |
| bundle | 20 | 7 manifest + 3 patch + 3 build/lib + 1 core-row + 2 docs + 2 hub（统一插件：18） |
| tool-bundle | 29 | 上述 + patch-name + 8 个 TS/tsconfig 检查（统一插件：27） |
| infra / unknown | 0 | 只发 `unsupported-kind` warning |

### 2.4 检查项全表

`E`=error，`W`=warning，`I`=info；`†`=存在于 `CHECK_SCHEMA` 但实际永不产生；`*`=不在 `CHECK_SCHEMA`，按 warning 处理。

| 组 | code | 级别 | 触发/判定 |
|---|---|---|---|
| Manifest | `no-manifest` | E | `package.json` 缺失或 JSON 非法 |
| Manifest | `invalid-name-format` | E | name 非 string 或不符合 npm 名规则 |
| Manifest | `non-org-recommended-name` | W | 合法但不在 `@deepseek-ai/*`、`@dsh-external/*`、`@omdsh/*`、`dsh-*` |
| Manifest | `missing-main-or-types` | E | `main`/`types` 缺失、空、逃逸或非普通文件 |
| Manifest | `incomplete-files` | W | `files` 非数组或缺 `lib`/`src`/`cordis.patch.yml` |
| Manifest | `missing-peer` | W | 缺 `@deepseek-ai/cordis` 或 `cordis`；**不检查 `@deepseek-ai/dsh-tools`** |
| Manifest | `no-bundle-decl` | W | `dsh.bundle.patch` 缺失/空/目标无效；**只接受 string** |
| Patch | `no-patch` | E† | 读不到 `cordis.patch.yml` 时 `checkPatch` 直接返回 `[]`，**永不触发** |
| Patch | `malformed-patch` | E | 无 insert section，或 insert/update/disable/unknown 解析错误 |
| Patch | `patch-name-mismatch` | E | tool-bundle 的 insert entry `name` 非空且 ≠ package name |
| Patch | `duplicate-row-id` | E | insert entries 重复 id |
| Patch | `unexpected-fields` | W* | entry 字段非 `id/name/config` |
| Build | `no-source-entry` | E | tool-bundle 无 `src/index.ts` |
| Build | `no-tsconfig` | E | tool-bundle 无 `tsconfig.json` |
| Build | `tsconfig-extends-unresolved` | W | tsconfig extends 无法离线解析/深度 >5 |
| Build | `missing-ts-ext-imports` | E | src 使用相对 `.ts` 导入但缺 `allowImportingTsExtensions` |
| Build | `missing-rewrite-imports` | E | 有 `.ts` 导入且 allow=true，但缺 `rewriteRelativeImportExtensions` |
| Build | `lib-layout-mismatch` | E | `outDir` 与 `main` 目录布局不一致 |
| Build | `types-path-mismatch` | W | `declarationDir` 与 `types` 前缀不一致（Windows `\` 会误报） |
| Build | `implicit-node-types` | W | 用 `Buffer.`/`node:` 但 tsconfig 未显式 `types:["node"]` |
| Build | `stale-ts-imports` | E | `lib` 产物残留 `.ts` 相对导入或 `new URL('./x.ts')` |
| Build | `no-build-script` | W | 缺 `build`/`prepare` 或缺 `prepack` |
| Build | `no-build-entry` | E | `lib/` 不存在且无 `build`/`prepare` |
| Build | `scan-truncated` | I | src 扫描超预算被截断 |
| Registry | `malformed-registry-manifest` | E | `dsh.plugin.json` 缺失/JSON 非法 |
| Registry | `invalid-registry-id` | E | id 不匹配 `^[a-z0-9][a-z0-9-]*(/[a-z0-9][a-z0-9-]*)?$` |
| Registry | `invalid-registry-version` | W | version 非 semver |
| Registry | `registry-main-missing` | E | `main` 缺失/逃逸/非普通文件 |
| Registry | `registry-client-main` | W | 已声明 `client.main` 但无效 |
| Registry | `registry-client-contract` | W | `client.inject` 非数组 |
| Registry | `invalid-engines-dsh` | W | `engines.dsh` 非合法 semver range；**不支持 `>=0.1.0 <0.2.0` 这种空格 AND** |
| Registry | `malformed-contributes` | W | `contributes.tools/skills` 非数组 |
| Ecosystem | `core-row-id` | E | patch entry id ∈ `tools/session/llm/web/permission` |
| Ecosystem | `missing-profile-install-example` | W | README 缺 `dsh plugin --profile X add` |
| Ecosystem | `manual-install-only` | W | 无 patch 或 README 无标准安装示例 |
| Ecosystem | `core-modification-required` | W | README/scripts 默认流程要求 `git apply`/`cp` 进核心 |
| Hub（旧实现） | `not-in-hub` | W | 本地/远程 catalog 可达但身份不匹配；**统一插件移除** |
| Hub（旧实现） | `hub-skipped` | I | 无本地 catalog 且 `gh` 失败；不计 warning；**统一插件移除** |
| 额外 | `malformed-skill` | W* | SKILL.md 缺失或 frontmatter 缺 name/description |
| 额外 | `malformed-collection` | W* | catalog.json 缺失/非法或缺 `collection`/`plugins` |
| 额外 | `unsupported-kind` | W* | infra/unknown 跳过详细检查 |

### 2.5 报告与判定

- `verdict`：有 error → `fail`；否则有 warning → `warn`；否则 `pass`（`src/report.ts:169-172`）。
- `strict`：把不在 `ERROR_CODES` 的 issue 升级为 error，但 `hub-skipped`/`scan-truncated` 除外。
- `checks`：按形态过滤 `CHECK_SCHEMA`；**没有对应 issue 就算 pass**。因此「未执行/解析失败/不适用」也会被算作 passed（`src/report.ts:152-158`）。
- `suggestions`：按模板映射并去重；未知 code 回退为「处理问题 <code>: <detail>」。
- hub（旧实现，统一插件**移除**）：本地候选 `DSH_HUB_SOURCE` → `./hub/catalog.source.json` → `./hub/catalog.json` → `~/.dsh/hub/catalog.source.json`；否则 `gh api .../catalog.json`（15s、8MB）。全部失败降级 `hub-skipped`。移除原因：hub 不属于 0.2 核心，且 `gh`/`git` 子进程破坏「零子进程/零网络」的安全契约。

### 2.6 安全模型与实现边界

- **只读**：旧实现没有写文件/构建/执行 tsc；但 `hub.ts` 使用 `child_process.execFile` 执行 `gh` 和 `git -C <dir> remote get-url origin`（`src/hub.ts:7,147,178`）。README 的「仅 readdir/stat/readFile」不准确。**统一插件移除 hub，改为零子进程/零网络。**
- **零业务依赖**：`package.json` 无 `dependencies`，运行时第三方只有 peer `@deepseek-ai/dsh-tools`；`@deepseek-ai/cordis` 是 type-only import。
- **路径**：`resolveWithin` 对 `main/types/patch` 做绝对路径、`..`、lstat symlink、非普通文件、realpath 双重校验（`src/paths.ts:27-48`）；但顶层 `package.json`、`dsh.plugin.json`、`README.md`、`cordis.patch.yml`、`tsconfig.json` 直接 `readFile`，没有 lstat containment。若这些文件是 symlink，可读取仓库外内容。
- **资源**：`check` 的 `path` 不受 workspace 限制，可指向任意目录；`package.json`/README/patch/scripts/tsconfig 无大小上限；`collectTextsBounded` 先 `readFile` 再扣预算，单个巨大文件可造成内存压力。

### 2.7 主要缺陷（按严重度）

1. **高｜`no-patch` 实现缺失**：`patch.ts:160-167` 读失败返回 `[]`，manifest 只给 `no-bundle-decl` warning；`report.ts:108` 的 error 项永远 pass。缺 patch 的 bundle 最多 warn，不会 fail。
2. **高｜issue 与 `CHECK_SCHEMA` 脱节**：`malformed-skill`、`malformed-collection`、`unsupported-kind`、`unexpected-fields` 不在矩阵/`ERROR_CODES`；结构损坏的 skill/collection 只 warn。registry 的 `invalid-name-format` 反向不在 registry 矩阵，可能出现 `verdict=fail` 但 `checks.failed=0`。
3. **高｜checks 统计虚高**：无 issue 即 pass，未执行/跳过/解析失败都算 passed；strict 下 verdict 与 checks 可能不一致。
4. **中｜`scan` 静默截断**：`MAX_REPOS=50`，超过直接 `break`，不返回 `scan-truncated`；每个 repo 顺序执行 `git remote`（最多 1s）+ hub，配合 5s tool timeout 容易超时。
5. **中｜hub 缓存与匹配（旧实现；统一插件移除后消失）**：`remoteCatalogFetch` 模块级 Promise 首次失败后永久缓存失败，长驻 web profile 不重试；`catalogMatches` 裸名时有 `null === null` 误匹配；本地 catalog 优先可能长期陈旧。
6. **中｜0.2 清单兼容**：`missing-peer` 不检查 `@deepseek-ai/dsh-tools`；`dsh.bundle.patch` 只接受 string，不支持 0.2 的 `string[]`；`isValidSemverRange` 不支持空格 AND。
7. **中｜tsconfig/Windows/注释**：根 tsconfig 是 JSONC 或非法 JSON 时走 `tsconfig-extends-unresolved` warning 而非 `no-tsconfig` error；`types-path-mismatch` 用 `split('/')` 不处理 `\`；`codeLines` 不剥离行内注释；`isPathInside` 跨盘符可能误判。
8. **低｜死代码/重复**：`src/invariant.ts` 未被任何 patch/export 挂载，且依赖已移除的 `dsh-invariants`；`parsePatchInsert` 仅测试使用；两套 walker 预算不一致。

### 2.8 README 声明 vs 实现

| README 说法 | 实际 |
|---|---|
| 「33 项」 | `CHECK_SCHEMA` 37 项；加 schema 外 code 共 41 个 |
| 「38 用例」 | 8 个 spec 共 84 个 `it` |
| 「仅 node 内置模块（fs/path/child_process）」 | 运行时 import `@deepseek-ai/dsh-tools`，并执行 `gh`/`git` |
| `no-patch` 为 error | 从未产生 |
| 「DSH 0.1.5-rc.1 兼容已验证」 | peer `<0.2.0`，0.2.1-rc.5 不通过 |
| 「8 个插件全部 pass、零 warning」 | 仓库内无 fixtures/日志，未验证 |

### 2.9 与 DSH 0.2.1-rc.5 的兼容性

- **硬冲突**：peer `@deepseek-ai/dsh-invariants >=0.0.1-rc.1 <0.2.0`、`@deepseek-ai/dsh-tools >=0.0.1-rc.1 <0.2.0`，且无 `engines.dsh`。`evaluatePluginCompatibility` 在无 `engines.dsh` 时逐个检查 `@deepseek-ai/dsh*` peer，当前 runtime 0.2.1-rc.5 不满足。
- `@deepseek-ai/dsh-invariants` 在 0.2.0-rc.2 起已移除（`docs/upgrade-guide/v0.2.0-rc.2/remove-runtime-invariants/guide.md`）。
- `dsh.bundle.patch` 在 0.2 类型为 `string | string[]`（`packages/util/package-manifest/src/types.ts:71`），本插件 `form.ts` 与 `manifest.ts` 只认 string。
- `files` 强制要求 `src` 不符合 0.2 发布实践：官方包 `files` 通常只含 `lib`/`locale`，不要求 `src`。
- `engines.dsh` 只在 registry 检查，bundle/tool-bundle 不检查；而 0.2 兼容门禁优先看 `engines.dsh`。

### 2.10 可复用资产

- 形态识别与检查矩阵（registry/skill/collection/bundle/tool-bundle）。
- 构建陷阱检查：tsconfig 继承、`.ts` 导入、`lib` 残留、`main/types` 布局。
- `CHECK_SCHEMA` + `suggestions` 的固定检查项报告模型。
- `core-row-id`、Profile Bundle 安装文档检查。

## 3. dsh-security-audit

### 3.1 定位、威胁模型与用户

**定位**：DSH 本机安全审计插件，防御性、只读；审计配置、凭据存储元数据、已安装插件来源、关键路径权限、会话文件结构、网络暴露面；输出脱敏、可复现、可定位的风险报告（README:5,19）。

**威胁模型（推断）**：保护对象是 `$DSH_HOME` 下的 API Key、token、会话内容、插件加载边界；adversary 主要是误配置、不可信插件包、本机文件系统上的静态恶意内容，而不是远程网络攻击者。审计器假设扫描期间文件相对稳定，对本地可写攻击者的 TOCTOU/junction 替换没有完整建模。

**目标用户**：DSH 运维者、安全审查者、插件安装前审查者。

**痛点**：

- `plugin-check` 只做结构/合规，不评估凭据暴露面、危险能力和路径逃逸。
- `session-health` 只做健康诊断，不涉及来源可信度与安全风险裁定。
- 手工排查不可复现：凭据位置、权限、监听端口、插件来源分散多处，逐项人工检查易遗漏且无法留档。

### 3.2 工具契约

| 项 | 内容 |
|---|---|
| 工具名 | `security_audit` |
| 注入 | `inject: ['tools']` |
| 参数 | `action: 'scan_config' \| 'scan_plugins' \| 'scan_sessions' \| 'scan_network' \| 'report' \| 'rules'`（必填）；`root?: string`；`profile?: string`；`strict?: boolean`；`detail?: boolean`；`includeSourceScan?: boolean` |
| 输出 schema | `{ type: 'json' }`，`render` 为 `JSON.stringify(value)`（`src/index.ts:86-89`） |
| 超时 | `timeoutMs: 30000`（`src/index.ts:99`） |
| 配置 | `allowedRoots?: string[]`、`allowedEndpoints?: string[]`（仅管理员声明，模型参数不能扩大） |

统一信封（`src/types.ts:104-117`）：

```ts
{
  tool: 'security_audit'; version: 1; root: string; platform: string;
  strict: boolean; verdict: 'pass'|'warning'|'fail'|'incomplete';
  riskVerdict: 'pass'|'warning'|'fail';
  coverageVerdict: 'complete'|'incomplete';
  summary: { critical; high; medium; low; info; passed; skipped; errors };
  findings: Finding[]; checks: CheckResult[]; truncated: boolean;
}
```

`rules` 例外：返回 `{ tool, action: 'rules', platform, rules }`，没有 `version/root/verdict`。

### 3.3 规则全表（35 条）

全部 `platforms: 'all'`、`ruleVersion: 1`。`F`=finding，`P`=pass，`S`=skipped，`E`=error。

#### config（8）

| code | Severity | Critical | 检测逻辑 / 证据 |
|---|---|---|---|
| `secret-in-settings` | high | 是 | 非 credentials 配置命中 secret regex；证据含 path/line/secretKind/secretLength/fingerprint |
| `credential-file-permissions` | high | 是 | credentials 文件 POSIX mode；other-read/write high，group-read/write medium |
| `plaintext-external-endpoint` | high | 是 | 凭据相关 URL 为 http 且非 loopback |
| `external-credential-target` | high | 是 | URL 含 userinfo，或 credentials 文件/凭据语义 key 指向非 loopback |
| `env-expansion-missing` | medium | 否 | 文本中 `${VAR}` 不在 `ctx.env` |
| `profile-path-outside-root` | high | 是 | 仅检查 `.` 开头的相对 link/patch/root/path；词法 resolve 后越界 |
| `inline-private-key` | critical | 是 | 非 credentials 文件出现 PEM 私钥头 |
| `unknown-config-format` | info | 否 | 解析失败 |

#### plugins（12）

| code | Severity | Critical | 检测逻辑 |
|---|---|---|---|
| `plugin-unresolved` | high | 是 | bundle/patch 声明在 root/profile `node_modules` 或 source 路径无法解析 |
| `plugin-path-outside-root` | high | 是 | 设计上 entry 逃逸根；实际 `resolveContainedSafe` 吞掉所有 `PathEscapeError`，规则几乎不可达 |
| `plugin-unpinned-git` | medium | 否 | git source 未固定 commit/tag |
| `plugin-workspace-runtime` | medium | 否 | `link:`/`workspace:` 运行时依赖 |
| `plugin-package-mismatch` | high | 是 | patch 声明 name 与解析包 name 不一致 |
| `duplicate-row-id` | medium | 是 | 跨 profile 重复 row id |
| `dynamic-code-execution` | high | 否 | 源码 regex：eval/new Function/vm |
| `process-execution-capability` | medium | 否 | child_process/spawn/exec/fork/worker_threads |
| `network-capability` | medium | 否 | net/http/https/dgram/fetch/WebSocket |
| `undeclared-runtime-file` | medium | 否 | main entry 的相对 import 未被 `files`/`exports` 覆盖 |
| `install-script` | medium | 否 | preinstall/install/postinstall 非空 |
| `secret-like-file` | high | 否 | 插件包深度 2 内 `.env/*.pem/*.key/*.p12/*.pfx/*.keystore/id_rsa` |

#### sessions（8）

| code | Severity | Critical | 检测逻辑 |
|---|---|---|---|
| `session-root-permissions` | high | 是 | sessions 目录 POSIX mode 过宽 |
| `session-file-permissions` | medium | 否 | session 文件 mode 过宽 |
| `session-symlink` | high | 是 | sessions 下任何 symlink/junction |
| `session-non-zstd` | low | 否 | 预期 zstd 位置文件 magic 非 zstd |
| `session-torn-frame` | medium | 否 | frame header/block 截断 |
| `session-suspicious-expansion` | high | 是 | 声明 FCS ≥1MiB 且 FCS/压缩文件 >100:1 |
| `session-oversized-frame` | medium | 否 | 声明 FCS >16MiB |
| `session-temp-residue` | low | 否 | `*.tmp`/`*.part`/`*~` 等残留 |

#### network（7）

| code | Severity | Critical | 检测逻辑 |
|---|---|---|---|
| `listen-all-interfaces` | high | 是 | listen/bind/address/host 为 `0.0.0.0`/`::`；有 auth 证据降 medium |
| `plaintext-http-external` | high | 是 | 任意 http URL 非 loopback |
| `proxy-credential-route` | medium | 否 | 配置 http(s) proxy 且存在 credentials 文件 |
| `external-model-discovery` | high | 是 | discovery/model URL 非 loopback 且未 allowlist |
| `weak-cors` | medium | 否 | 任意 origin key 值为 `*`/`**` |
| `missing-auth-on-exposed-service` | high | 是 | 非 loopback listen 且无 auth 证据 |
| `unknown-listener-state` | info | 否 | 实际 bind 状态无法确定 |

### 3.4 风险裁定

- `riskVerdict`：critical/high → `fail`；medium → strict 时 `fail`，否则 `warning`；low → `warning`；info/空 → `pass`（`src/runner.ts:129-134`）。
- `coverageVerdict`：`internal-error` 且 `state=error` → `incomplete`；critical 规则 `error` → `incomplete`；critical 规则 `skipped` 且 `skipReason ∈ {platform, permission}` → `incomplete`；其余（`budget`/`config`/`not-applicable`、非 critical）不降级（`src/runner.ts:136-149`）。
- `verdict` 优先级：`fail > incomplete > warning > pass`。
- **README 说「skipped/error 一律 incomplete」不成立**：只有 critical 规则且特定 skipReason 才降级；非 critical 的 config skip 仍为 `complete`。
- `capability finding` 措辞是「能力存在，需人工确认」，但 `dynamic-code-execution` 的静态 severity 是 high，会直接使 `riskVerdict=fail`，与「不裁定恶意」语义冲突。

### 3.5 安全模型实现

- **只读**：`src/` 只有 `fs.lstat/readdir/readFile/open('r')/realpath`；无 `writeFile`/`mkdir`/`rm`。
- **无子进程**：全 `src/` 无 `child_process` 导入；`source-capabilities.ts` 只是 regex 字符串。
- **无网络**：无 `net/http/https/dgram/fetch/WebSocket` 导入；`network/classify` 只做 URL 解析。
- **无动态 import**：只有 `import('../types.ts')` 类型标注（会被 TS 擦除）。
- **脱敏**：PEM/sk-/AKIA/gh*/xox*/dsh_/generic secret 正则；`Redactor` 构造时 `randomBytes(32)`，HMAC-SHA256 取前 16 hex；输出只含 `secretKind/secretLength/fingerprint/path/line`（`src/redact.ts:39-104`）。
- **路径围栏缺口**：
  - `readFileCapped` 先 `lstat` 再读原路径，存在 symlink swap 的 TOCTOU 窗口（`src/paths.ts:114-125`）。
  - `discoverConfigFiles` 只 `lstat` 跳过 symlink，没有逐文件 realpath/containment。
  - `plugins/discover` 多处 raw `fs.readFile`，不 lstat/不限大小/不 realpath；`pkg.main` 可为 `../../...`，可逃出包目录。
  - `assertWithin` 是纯字符串 containment，不解析 junction/symlink。
  - hardlink 无法由 lstat 识别（推断）。
- **预算**：文件 ≤200、插件 ≤200、会话 ≤1000、findings ≤1000、源码单文件 ≤1MiB/累计 ≤64MiB、输出 ≤2MiB、单 action 10s/report 30s。部分常量未使用（`concurrency`、`sessionFileBytes`），`findSecretLikeFiles` 没有 deadline/文件数上限。

### 3.6 主要缺陷（按严重度）

| 级别 | 缺陷 | 证据/影响 |
|---|---|---|
| P0 | 0.2 peer gate 使插件无法加载 | `package.json:21-25` 的 `<0.2.0` 对 0.2.1-rc.5 不满足 |
| P0 | `JsonValue` 从 `@deepseek-ai/dsh-tools` 根导入，0.2 不导出 | `src/index.ts:22`；0.2 根导出列表无 `JsonValue`，typecheck 失败 |
| P0 | `dsh-invariants` 在 0.2 不存在 | `src/invariant.ts:8`；构建失败 |
| P0 | `plugin-path-outside-root` 是死规则 | `resolvePluginLocation` 全部走 `resolveContainedSafe`，后者 catch 所有错误返回 null |
| P0 | 4 字节 zstd 文件让整个 sessions 扫描 internal-error | `parseFrameHeader` 对 `<5` 返回 null，`analyzeZstd` 随后 `getUint8(4)` 抛 RangeError |
| P0 | 单个 malformed URL 让整个 `scan_config` 失败 | `new URL(value)` 未 try/catch |
| P1 | 0.2 主配置被 `scan_config` 跳过 | `cordis.patch.yml` 分类为 `patch`，`scan_config` 直接 continue；`settings.yaml` 已迁为 `.imported` |
| P1 | 0.2 official bundle 被误报 unresolved | 只在 root/profile `node_modules` 找；0.2 先从 installation anchor 解析；pnpm symlink 被 `resolveContained` 拒绝 |
| P1 | root 不存在/不可读仍可 pass+complete | `fixedRoot` realpath 失败回退 raw；discovery 返回空；只推 `secret-in-settings skipped(not-applicable)` |
| P1 | warnings/读取错误被吞 | `ConfigDiscovery.warnings`/`SessionsDiscovery.warnings` 没有 caller 使用；`scanNetwork` 读取失败直接 return |
| P1 | 脱敏承诺被 raw source/script/path 值破坏 | `plugin-unpinned-git` 输出 source 前 40 字符；`install-script` 输出 script；`profile-path-outside-root` 输出路径值；`displayUrl` 保留路径末 8 字符 |
| P1 | 多 frame / 无 FCS 的 zstd 检测不足 | `analyzeZstd` 只解析第一帧，`frames=1` 固定；后续 frame 的 torn/oversized/bomb 全部漏检 |
| P2 | 绝对路径/Windows drive 的 `profile-path-outside-root` 漏检 | 只查 `.` 开头相对路径 |
| P2 | parse 失败时 URL 检查完全没跑 | else 分支只 `checkPathFields({})` |
| P2 | `detail` 是死参数 | `ctx.detail` 只赋值，从未读取 |
| P2 | Windows ACL 导致永久 incomplete | win32 权限检查 unsupported；`session-root-permissions` 是 critical，skip(platform) → coverage incomplete |
| P2 | 输出预算按字符不是字节 | `JSON.stringify(...).length` 对多字节内容低估 |
| P2 | `localeCompare`/`readdir` 顺序影响确定性 | 排序依赖 locale，listen 证据选择依赖遍历顺序 |

### 3.7 与 DSH 0.2.1-rc.5 的兼容性

- peer `@deepseek-ai/dsh-tools`/`dsh-invariants` `<0.2.0`，0.2.1-rc.5 不满足；`@deepseek-ai/cordis ^4.0.1` 对 4.0.5 满足。
- 包名 `@deepseek-ai/dsh-security-audit` 但仓库在 `omdsh-dev`，且 `private: true`；第三方占用官方 scope，发布不可行且有仿冒风险。
- `JsonValue` 类型导入需改为 `@deepseek-ai/dsh-util-values`。
- `dsh-invariants` companion 需删除；`src/invariant.ts` 未被挂载，是死代码。
- 0.2 配置布局：`settings.yaml` 被一次性迁移为 `settings.yaml.imported`；实际配置在 `profiles/<name>/cordis.patch.yml`。`scan_config` 跳过 patch 类文件，导致主配置漏扫。
- 0.2 插件解析：official bundle 从 installation anchor 解析；pnpm `node_modules` 常为 symlink，旧 `resolveContained` 拒绝 symlink，导致误报 unresolved。
- 0.2 sessions：`session.vN.jsonl.zstd`，append 是多 frame；旧 `analyzeZstd` 只看第一帧。
- 0.2 `credentials`：`$DSH_HOME/.credentials.yaml` 仍存在；旧 `CREDENTIALS_RE` 不匹配 dotfile，但 `SECRETISH_RE` 兜底归为 credentials。

### 3.8 可复用资产

- 35 条规则分类与 severity/critical 元数据。
- `riskVerdict` + `coverageVerdict` 双维度判定；`skipped`/`error` 不计 pass 的设计。
- 脱敏协议（类型/长度/HMAC fingerprint/path/line）与 secret regex。
- 预算/deadline/稳定排序/截断的报告结构。
- `allowedRoots`/`allowedEndpoints` 管理员配置模型。

## 4. dsh-session-health

### 4.1 定位与痛点

**定位**：对 `$DSH_HOME/sessions` 下的多帧 zstd 会话文件做帧级扫描诊断（torn/损坏/空会话/stray），注册 `session_health` 工具，只读。

**痛点**：

- DSH 会话文件是多个 zstd frame 的串联（一个 19MB 会话可达 119,952 个 frame）；用单帧解码 API 读多帧文件只能看到 header，曾导致「会话全空」误判。
- 会话损坏/写入中断/空会话/残留文件没有产品级诊断入口，只能人手工写脚本。
- 与 `dsh-session-repair-skill`（修复）互补：本工具只读发现，repair 技能修复。

### 4.2 工具契约

| 项 | 内容 |
|---|---|
| 工具名 | `session_health` |
| 注入 | `inject: ['tools']` |
| 参数 | `action: 'scan' \| 'file' \| 'stats'`（必填）；`path?: string`；`deep?: boolean`；`detail?: boolean` |
| 输出 schema | `{ type: 'string' }`，`execute` 返回 JSON 字符串（`src/index.ts:195-200`） |
| 超时 | `timeoutMs: 5000` |

报告字段：

```ts
{
  root: string; scanned: number;
  errors: Partial<Record<IssueCode, number>>;
  suspicious: Partial<Record<IssueCode, number>>;
  totals: { bytes: number; frames: number; estimatedEventBatches: number };
  detail: FileDiagnosis[];
  deep: boolean | 'unavailable';
  suggestions: string[];
}
```

`FileDiagnosis`：`id/path/bytes/frames|null/estimatedEventBatches|null/issues[]`，deep 时附 `deepInfo`。

### 4.3 Issue code

| code | 分桶 | 判定 |
|---|---|---|
| `missing` | error | 会话 id 解析不到文件；实际 `resolveSessionPath` 直接 throw，仅 deep 竞态可产生 |
| `empty` | error | 0 字节 |
| `not-zstd` | error | 前 4 字节非 `28 b5 2f fd`，或明文 `.jsonl` |
| `invalid-magic` | error | 中间帧 magic 非法 |
| `torn` | error | EOF 打断帧尾部 |
| `reserved-header` | error | 帧头保留位非法 |
| `reserved-block` | error | block 头保留类型 |
| `bad-header` | error | deep 模式首帧不是 session header |
| `empty-session` | suspicious | 只有 1 帧且 mtime 超过 1 分钟 |
| `oversized-single-frame` | suspicious | 只有 1 帧且 >1MB |
| `interrupted` | suspicious | deep：`turnStarts > turnEnds` |
| `stray-file` | suspicious | `*.tmp` / `*.tmp.zstd` |
| `deep-corrupt` | error | deep 解码/解析失败 |
| `deep-read-error` | error | deep 读取失败 |
| `deep-skipped-large` | suspicious | 超过 deep 大小上限 |

### 4.4 zstd 帧扫描器

`scanZstdFrames`（`src/zstd-scan.ts:27-97`）零依赖，仅 DataView：

- 每帧读 4B magic `0xFD2FB528`；首帧错/长度 <4 → `not-zstd`；中间帧错 → `invalid-magic`。
- frame header descriptor：`&0x18` 保留位 → `reserved-header`；按 FCS/singleSegment/dict 跳过 window/dict/FCS。
- block header 3B LE：last/type/size；type=3 → `reserved-block`；RLE 负载 1B，否则 blockSize。
- last block 后 checksum 4B；完整帧记 `[start,end)`；`tornStart` 是当前帧起点。
- 不支持 skippable frame（0x184D2A50–5F），不校验 checksum、不校验解压内容、不校验 blockSize。
- 资源预算：scanner 无字节上限，仅 `maxFrames`；index 用 1MB 单帧启发式；deep 16MB 压缩/64MB 解压/20 万事件。

### 4.5 文件枚举与路径围栏

- 布局假设：`<root>/<cwd编码>/<session-id>/session.jsonl.zstd`，兼容 `<root>/<id>/...`；深度 2。
- **只认精确 `session.jsonl.zstd`**（`src/files.ts:104,145,169,171`）；`.jsonl` 归 jsonl，`.tmp`/`.tmp.zstd` 归 stray，其余忽略。
- session id 白名单 `^[A-Za-z0-9._-]+$`；拒绝 `/`、`\`、`..`、盘符、`.`/`..`。
- `isWithin` 对 root/target 都 `realpath`，精确或 `rootReal + sep` 前缀；target 不存在 → false。
- 枚举 `lstat`，symlink warning + skip；`resolveSessionPath` 绝对路径分支先 lstat 拒 symlink，再 containment；id 分支逐 project 查找，命中后再 containment。
- 只读：仅 readFile/readdir/lstat/stat/access/realpath。
- Windows：UNC（`\\server`）和 `\\?\` 不被绝对路径分支识别，落入非法 id；junction 无专门测试；lstat→readFile 有 TOCTOU。

### 4.6 主要缺陷

| 级别 | 缺陷 | 证据/影响 |
|---|---|---|
| P0 | 只认 `session.jsonl.zstd` | `src/files.ts:104,145,169,171`；本机 118 v4 + 19 v3 仅 1 个旧名，旧枚举器只识别 1/138 |
| P0 | `invalid-magic` 未映射 | scanner 产生 `invalid-magic`，但 `index.ts:63-68` 的 switch 没有 case，中间帧损坏漏报 |
| P1 | deep 先 readFile 再查 16MB | `src/deep.ts:65-76`，超大文件先占内存，上限失效 |
| P1 | deep 导入 `@deepseek-ai/dsh-session-persistence-jsonl/src/zstd.ts` | 发布包 `files` 不含 `src`，Node 24 strip-only 在私有 decoder 参数属性处报 `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`；deep 实际降级 |
| P1 | `attachDeep` 对 stray/empty/jsonl 也执行 | 0B 文件得 bad-header，明文 jsonl 得 deep-corrupt |
| P1 | 5s 总超时 + 串行整文件读 | 大目录/大会话易超时 |
| P2 | `missing` 不可达；`empty-session` 60s；`oversized` 1MB | 文档不符；活跃空会话被建议清理 |
| P2 | 中断检测忽略 truncated/reason | `turnStarts > turnEnds` 对截断大会话误报 interrupted |
| P2 | 无 checksum 校验、offsets 全量保留 | 帧级漏 payload 损坏；12 万帧内存开销 |
| P3 | 死代码 `invariant.ts`、未用 imports | 0.2.1 构建/维护风险 |

### 4.7 与 DSH 0.2.1-rc.5 的兼容性

- peer `<0.2.0`；`dsh-invariants` 已移除。
- `SESSION_FORMAT_VERSION=4`（`packages/core/session/src/types.ts:90`）；文件名 `session.vN.jsonl.zstd`（`packages/session/session-format/src/filename.ts:14-16` + `format.ts:58-60`）。
- 布局仍 `<root>/<project>/<session>/`，project key 用 `projectKey(cwd)`；session id 用 `encodeSegment`，可含 `~XXXX` 转义，旧 `SESSION_ID_RE` 不接受 `~`。
- `ctx.sessionPersistence.list()` 是权威目录：返回 `header`、`formatStatus: 'current'|'migration-required'`、`revision`、`eventCount?`、`sizeBytes?`（`packages/session/session-persistence/src/index.ts:50-60,203`）。
- DSH 0.2 内建 torn-tail 修复：读取时 `scanLog` 返回 `tornTruncateTo`，写路径先截断再 append（`session-persistence-jsonl/src/index.ts:1452`、`storage.ts:328-330`）；`interruptedTurnClosers` 会把开放 turn 补成合成 `turn/end`（`packages/core/session/src/repair.ts`）。因此 session-health 的 `torn`/`interrupted` 应区分「可恢复」与「不可恢复」，不能直接建议删除。
- `@deepseek-ai/dsh-session-persistence-jsonl` 根入口不导出 `scanZstdFrames`；`./src/*` 子路径在 exports 中，但发布 `files` 不含 `src`。稳定路径是 `ctx.sessionPersistence` + 自研 scanner，而不是 private import。

### 4.8 可复用资产

- `zstd-scan.ts` 的帧边界状态机（可移植为 shared `core/zstd`）。
- issue code 分类（error/suspicious）与 suggestions 模板。
- 只读/路径围栏/尺寸预算设计。
- `deep` 模式的流式统计与降级策略。

## 5. 横向对比

| 维度 | dsh-plugin-check | dsh-security-audit | dsh-session-health |
|---|---|---|---|
| 领域 | 插件仓库合规 | 本机运行时安全 | 会话文件完整性 |
| 输入根 | 任意仓库目录 | `$DSH_HOME`（或 allowedRoots） | `$DSH_HOME/sessions` |
| 工具 | `plugin_check` | `security_audit` | `session_health` |
| Actions | check/scan/schema | 6 个 scan/report/rules | scan/file/stats |
| 源码行 | 1,625 | 3,374 | 749 |
| 测试 | 84 `it` | 112 `it` | 31 `it` |
| 运行时依赖 | dsh-tools peer；旧实现含 gh/git 子进程（统一插件移除） | dsh-tools peer；无子进程/网络 | dsh-tools peer；deep 动态 import 私有包 |
| 报告 | pass/warn/fail | risk + coverage + verdict | errors/suspicious + suggestions |
| 主要安全资产 | 路径 containment（部分） | 脱敏、预算、路径围栏（部分） | 路径围栏、只读 |
| 主要弱点 | checks 虚高、no-patch、0.2 清单 | 0.2 配置漏扫、规则死代码、脱敏缺口 | v4 文件名、deep 私有 API、invalid-magic |

**共性**：

- 都是 `inject: ['tools']` + `defineTool` + Node 内置模块 + 只读。
- 都需要路径围栏、预算、稳定排序、报告判定。
- 都把「没读到」与「安全/健康」混淆的风险作为设计重点（但实现各有缺口）。

**差异**：

- 权限边界不同：plugin-check 读任意仓库；security 读敏感 home；session 只读 sessions。
- 数据敏感度不同：security 最高，session 次之，plugin-check 最低。
- 规则成熟度不同：security 规则最多但 0.2 失效最严重；plugin-check 规则可移植性最好；session 最小、最容易先落地。

## 6. 当前 DSH 0.2.1-rc.5 的需求与缺口

### 6.1 版本与安装面

**0.2 的兼容门禁**：

- `evaluatePluginCompatibility` 优先看 `engines.dsh`；没有 `engines.dsh` 时检查所有 `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*` peer；prerelease 参与 range（`packages/boot/app-boot/src/plugin-compatibility.ts:55-100`）。
- 安装预检失败会输出 `dsh: installation rejected: ... nothing was installed`；profile 加载时不合规 bundle 进入 `skippedBundles`，依赖行会被 `compatibility-preflight` 禁用（`profile.ts:750-765`、`compatibility-preflight.ts:97-120`）。
- 精确版本豁免写在 `profiles/<name>/compatibility.json`，键为 `pkg@version`，值为精确 DSH 版本数组；`dsh plugin allow-version` / plugin manager 管理（`profile-compatibility.ts:10-60`）。豁免只绕门禁，不等于适配。

**0.2 的包/组合格式**：

- `dsh.bundle.patch` 为 `string | string[]`，按顺序应用，每个路径相对包根（`packages/util/package-manifest/src/types.ts:69-73`）。
- profile 的 `dsh.profile.bundles` 是有序 bundle 列表；bundle 先从 installation anchor 解析，再从 profile 目录解析。
- Git 安装需要 `prepare` 脚本；pnpm 的构建脚本需在 `profiles/<name>/pnpm-workspace.yaml` 的 `allowBuilds` 中显式批准（`packages/boot/plugin-manager/src/build-approval.ts:24`）。
- 发布包 `files` 应包含 `lib` 与 patch，不要求 `src`；`exports`/`types` 决定 ESM/类型解析。
- 第三方包不应使用 `@deepseek-ai/` scope；官方 scope 只属于 DSH 项目。

**缺口**：

| 缺口 | 旧实现 | 0.2 要求 | 补全 |
|---|---|---|---|
| 兼容性声明 | 无 `engines.dsh`，peer `<0.2.0` | `engines.dsh` 或 0.2 peer | 所有包加 `engines.dsh: ">=0.2.1-rc.5 <0.3.0"`；peer 改 0.2 线 |
| `dsh.bundle.patch` 数组 | 只认 string | `string \| string[]` | 解析/校验每个文件，按序应用 |
| `engines.dsh` 检查 | 只对 registry | bundle/tool-bundle 也要 | 新增 `invalid-engines-dsh` 对 bundle 适用 |
| peer 完整性 | 只查 cordis | 工具插件需 dsh-tools | 检查 `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/cordis` 成对 |
| `files` 要求 | 强制 `src` | 发布包可无 src | 改为 `lib` + patch 必需，`src` 推荐 |
| Git 安装 | 只查 `build`/`prepack` | 需要 `prepare` | 增加 git-install 专用检查 |
| `allowBuilds` | 未检查 | 需显式批准 | 扫描 `pnpm-workspace.yaml`，报告 pending/true/wildcard |
| `compatibility.json` | 未检查 | 精确版本豁免 | 报告豁免项、过期项、被豁免的插件 |
| 官方 scope | 只做命名推荐 | 第三方不得占用 | `@deepseek-ai/*` 第三方包标 high finding |
| profile bundle 列表 | 未检查 | 有序、可缺失、可跳过 | 检查重复、缺失、skipped reason、optional |

### 6.2 运行时安全面

**0.2 布局变化**：

- `$DSH_HOME/settings.yaml` 被 settings 服务一次性迁移到 active profile，旧文件改名 `settings.yaml.imported`（`packages/settings/settings/src/index.ts:238-260`）。
- active profile 的实际配置文档是 `profiles/<name>/cordis.patch.yml`（`config-editor/src/index.ts:34`、`profile.ts:40`）。
- 凭据仍在 `$DSH_HOME/.credentials.yaml`（`credentials-local/src/index.ts:60-61`）。
- 插件来源/版本在 `profiles/<name>/package.json` 的 `dsh.profile.bundles` + dependencies；安装 anchor 是 DSH installation 的 `package.json`。
- `compatibility.json`、`pnpm-workspace.yaml` 是新的高价值审计对象。
- Web 监听由 `webserver.host/port/tls` 配置；0.2 在加载时拒绝 `0.0.0.0`/`::` 通配绑定（`packages/host/webserver/src/index.ts:78-100`），所以旧 `listen-all-interfaces` 规则对 webserver 本身已不适用；但仍需检查非 loopback 绑定和 TLS。
- MCP server 配置、skills 目录、hooks 是 0.2 的新攻击面；旧 audit 没有覆盖。

**缺口**：

| 缺口 | 旧实现 | 0.2 需求 | 补全 |
|---|---|---|---|
| 主配置扫描 | 扫 `settings.yaml`，跳过 `cordis.patch.yml` | 配置在 profile patch | 解析 list-of-map YAML；扫描 `config` 值中的秘密/URL/路径 |
| 旧配置残留 | 不检查 `.imported` | 迁移后可能残留敏感值 | 扫描 `settings.yaml.imported`，提示删除/脱敏 |
| 兼容性豁免 | 不检查 | `compatibility.json` | 报告豁免的插件/版本、过期/不可解析项 |
| 构建授权 | 不检查 | `allowBuilds` | 报告 `true`/pending/wildcard，关联 install script |
| 官方 scope | 不检查 | 第三方不得占用 | 对 `@deepseek-ai/*` 第三方包给 high finding |
| 安装来源 | 只看 patch `source` | profile dependencies 也有 git/link/file | 同时检查 `package.json` dependencies 与 `node_modules` 实体 |
| 安装 anchor | 只查 root/profile node_modules | 先 installation anchor | 支持 installation anchor + pnpm symlink realpath |
| MCP | 未覆盖 | stdio 命令/远程 URL/headers/auth | 新增 MCP 配置扫描（不启动 server、不联网） |
| Skills/Hooks | 未覆盖 | SKILL.md/脚本/路径 | 新增结构/路径/重复名/敏感内容检查 |
| Web 暴露 | 通用 listen 正则 | webserver host/TLS/auth | 精确读取 `webserver` 配置；非 loopback + 无 TLS 告警 |
| 日志/Spill | 未覆盖 | 可能含秘密/敏感内容 | 扫描 `$DSH_HOME/logs`、spill 目录的 secret-like 模式 |
| Windows ACL | 直接 unsupported | Windows 是主平台 | 至少诚实 skip；可选只读 ACL 查询（不执行写） |

### 6.3 会话面

**0.2 事实**：

- 当前格式 v4；文件名 `session.v4.jsonl.zstd`，历史 v3 文件 `session.v3.jsonl.zstd` 保留，读取时迁移。
- session 目录 `<root>/<projectKey(cwd)>/<encodeSegment(id)>/`；`_no-cwd` 用于无 cwd 会话；id 可含 `~XXXX` 转义。
- `ctx.sessionPersistence.list()` 返回权威快照：`header`、`formatStatus`、`eventCount?`、`sizeBytes?`（`packages/session/session-persistence/src/index.ts:50-60,203`）。
- 写路径会自动截断 torn tail；读取时 `openTurnClosers` 会补开放 turn 的合成结束事件（`packages/core/session/src/repair.ts`）。
- `scanZstdFrames` 在 `session-persistence-jsonl/src/zstd.ts` 可用，但不在根导出；发布 `files` 不含 `src`。

**缺口**：

| 缺口 | 旧实现 | 0.2 需求 | 补全 |
|---|---|---|---|
| 文件名 | 只认 `session.jsonl.zstd` | `session.vN.jsonl.zstd` + `.jsonl` | 通配 `session.v*.jsonl.zstd`，识别 v3/v4/plaintext |
| 权威目录 | 自己 walk 目录 | `ctx.sessionPersistence` 可用 | 优先 `list()`；文件系统 fallback 处理 stray/corrupt |
| 迁移状态 | 无 | `formatStatus` | 报告 `migration-required`、v3/v4 双份、迁移失败 |
| 路径编码 | `[A-Za-z0-9._-]+` 拒绝 `~` | `encodeSegment` 可含 `~XXXX` | 放宽 id/project 校验，仍拒绝分隔符/`..` |
| 多 frame | 扫描所有 frame（session-health 自己） | 多 frame 是常态 | 全帧扫描；不能只看第一帧 |
| 深度分析 | 私有 `src/zstd.ts` + 自定义解码 | 公共 `sessionPersistence.open(id,'read')` | 用公开句柄读验证后的事件；失败分类 |
| 事件完整性 | 只统计 turn/start/end | 需要 seq 连续性、tool call/result 配对、未知事件 | 增加结构性检查；区分可恢复与不可恢复 |
| 清理建议 | 直接建议删 stray/空会话 | 0.2 自动修复 torn tail | 先说明「DSH 可恢复」，再给只读建议，不自动删 |
| 大目录性能 | 串行读所有文件 + 5s 超时 | 1000 会话 | 并发/流式；先 stat/list，再按需深读 |
| SQLite 后端 | 未支持 | `sessionPersistence` 可换后端 | 通过服务抽象，不假设 JSONL |

### 6.4 工具/模型面

- 0.2 `ToolDefinition` 要求 `output.schema` + `render`；`execute` 返回规范 JSON 值（`packages/core/tools/src/index.ts:224-229`）。旧三个工具都满足，但 `plugin_check`/`session_health` 返回 JSON **字符串**，程序化使用不便，Code Mode 还需要二次 `JSON.parse`。
- 0.2 `timeoutMs` 是协作式 deadline，要求 `execute` 观察/转发 `exec.signal`（`packages/core/tools/src/index.ts:264-267`）。旧 `plugin_check`/`session_health` 完全忽略 `exec`；`security_audit` 传了 signal 但 deadline 与 tool timeout 口径不一致。
- `isConcurrencySafe` 未声明 → 默认 exclusive；三个工具都是只读，可以声明 `true`，但需要确保无共享可变状态。
- 0.2 根 `@deepseek-ai/dsh-tools` 不导出 `JsonValue`；类型应从 `@deepseek-ai/dsh-util-values` 取。
- 0.2 `dsh-invariants` 已移除，`<package>/invariant` 子路径不再存在。

**缺口**：

| 缺口 | 旧实现 | 0.2 要求 | 补全 |
|---|---|---|---|
| 输出类型 | JSON string | 规范 JSON 值 | 三个工具改对象输出；render 统一 `JSON.stringify` |
| 取消 | 忽略 `exec.signal` | 传播 signal | 所有 fs/循环检查 signal；超时按工具配置 |
| 并发 | 未声明 | 只读可并行 | 声明 `isConcurrencySafe: () => true` |
| 类型导入 | `JsonValue` from dsh-tools | 从 util-values | 改 import |
| 调用预算 | 5s/30s 混杂 | 按 action 配置 | `check` 5s、`scan` 30s、`security report` 30s、`session scan` 15s |
| 输出大小 | 2MB canonical | 模型上下文有限 | 默认 summary，`detail` 分档；硬上限 64KB/256KB |
| 工具数量 | 3 个独立插件 | 一个包 | 一个包三个工具；旧插件先卸载，避免同名注册冲突 |
| 提示词成本 | 三份长描述 | 精简 | 共享 `description` 模板；只暴露必要 action |

### 6.5 建议补全的功能清单（按优先级）

| ID | 优先级 | 领域 | 缺口 | 补全要求 / 验收 |
|---|---|---|---|---|
| G-01 | P0 | 兼容 | 三个包 peer `<0.2.0`，含已移除 `dsh-invariants` | 加 `engines.dsh: ">=0.2.1-rc.5 <0.3.0"`；peer 改 0.2 线；删除 invariant companion；`evaluatePluginCompatibility` 返回 undefined |
| G-02 | P0 | 构建 | `JsonValue` 从 dsh-tools 根导入 | 改从 `@deepseek-ai/dsh-util-values` 导入 type；`tsc` 通过 |
| G-03 | P0 | 清单 | `dsh.bundle.patch` 只认 string | 支持 `string \| string[]`；逐文件存在/containment；数组顺序应用 |
| G-04 | P0 | 会话 | 只认 `session.jsonl.zstd` | 识别 `session.v*.jsonl.zstd`、`.jsonl`、v3/v4、`_no-cwd`、`~XXXX` id |
| G-05 | P0 | 安全 | `scan_config` 跳过 profile patch | 解析 `profiles/*/cordis.patch.yml` 的 list-of-map；扫描 `config` 值；覆盖 `.imported` |
| G-06 | P0 | 会话 | 自己 walk 目录 | 优先 `ctx.sessionPersistence.list()`；`formatStatus` 报告迁移状态；FS fallback 仅处理 stray/corrupt |
| G-07 | P0 | 工具 | `exec.signal`/timeout 不一致 | 全工具传播 signal；按 action 设置超时；`isConcurrencySafe` |
| G-08 | P1 | 兼容 | 缺 `engines.dsh`/`compatibility.json` 规则 | 检查 engines 合法性、peer 成对、精确豁免、过期豁免、被豁免插件 |
| G-09 | P1 | 安装 | 缺 profile bundles 检查 | 重复/缺失/skipped reason/optional bundle；installation anchor |
| G-10 | P1 | 安装 | 缺 `allowBuilds` | 报告 true/pending/wildcard；关联 install script |
| G-11 | P1 | 供应链 | 缺官方 scope/来源检查 | `@deepseek-ai/*` 第三方标 high；git 未 pin、link/file、workspace 依赖 |
| G-12 | P1 | 包完整性 | `files` 强制 src、缺 exports/types | 检查 `lib`/patch/`exports`/`types`/`prepare`/`prepack` |
| G-13 | P1 | 安全 | 缺 MCP 扫描 | 解析 MCP server 配置：stdio 命令、远程 URL、headers/auth；不启动/不联网 |
| G-14 | P1 | 安全 | 缺 skills/hooks 扫描 | SKILL.md frontmatter、重复名、路径逃逸、hook 脚本能力 |
| G-15 | P1 | 安全 | 缺 webserver 精确检查 | 读 `webserver.host/port/tls`；非 loopback 无 TLS 告警；不探测端口 |
| G-16 | P1 | 安全 | 缺日志/spill 秘密扫描 | 扫描 `$DSH_HOME/logs`、spill、`.imported`；secret 只输出 fingerprint |
| G-17 | P1 | 会话 | 深度分析用私有 API | 用 `ctx.sessionPersistence.open(id,'read')`；失败分类；无公开 API 时降级 |
| G-18 | P1 | 会话 | 只扫第一帧/无 checksum | 全 frame 扫描；FCS 可选；逐帧 `zlib.zstdDecompress` 校验 checksum；预算 |
| G-19 | P1 | 安全 | P0 崩溃/死规则 | 修 4 字节 zstd、malformed URL、`plugin-path-outside-root`、raw read 路径围栏 |
| G-20 | P1 | 脱敏 | source/script/path/URL 泄漏 | 只输出类型/长度/fingerprint/redacted path；canary secret 测试 |
| G-21 | P1 | Windows | ACL 永久 incomplete | 明确 `skipped(platform)`；可选只读 ACL 查询；文档说明 |
| G-22 | P2 | 交互 | 无统一入口 | `/doctor` 命令输出三段摘要；不增加模型工具 |
| G-23 | P2 | Hub | 依赖 `gh` 子进程 | **已定：移除 hub 检查**；plugin_check 不再包含 `not-in-hub`/`hub-skipped`，保持零子进程/零网络 |
| G-24 | P2 | 关联 | 三域 findings 孤立 | 统一报告做跨域聚合（插件来源 + 安装脚本 + 配置暴露 + 会话权限） |
| G-25 | P2 | 输出 | 2MB canonical 过大 | `summary/standard/full` 三档；默认 64KB；`truncated` 明确 |

## 7. 整合可行性评估

### 7.1 技术判断

**可行**，理由：

- 三个工具都只依赖 `ctx.tools` + `defineTool` + Node 内置模块；没有互相冲突的服务名、事件或生命周期。
- 共享资产明确：路径围栏、限读、脱敏、预算、报告/verdict、稳定排序、测试 fixtures。
- 领域边界清晰：插件仓库 / 本机 home / sessions 三个根，可以在一个包内用三个工具分别约束。
- 0.2 的 `ctx.get('sessionPersistence')`、`ctx.get('pluginManager')` 可作为可选权威数据源；缺失时回退文件扫描，不破坏独立运行。
- 一个 npm 包可以导出多个插件入口；一个 `dsh.bundle.patch` 可以插入多行；安装一次即可。

**不可行/不建议**的部分：

- 不要把一个 2MB 的 security report 直接塞进模型上下文；必须分档/截断。
- 不要把三个工具合并成一个 `action` 枚举 15+ 值的巨型工具；模型选择错误率会上升，schema 也会膨胀。
- 不要让 plugin-check 继承旧的 `gh`/`git` 子进程；统一插件应保持零子进程、零网络，否则安全审计器自身违反安全模型。
- 不要保留 `@deepseek-ai/` 包名；统一到 `@omdsh-dev/`。

### 7.2 方案对比

| 方案 | 形态 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|
| A | 一个包 + 共享 core + 3 个工具 | 一次安装；模型选择准确；权限边界按工具；共享代码 | 一个版本线；包体较大 | **推荐** |
| B | 一个包 + 单个 `ops_audit` 工具（domain/action） | 工具列表只多一个；统一入口 | action 枚举过长；输出 union 复杂；模型易选错；权限边界混在一起 | 不推荐 |
| C | 三个独立包 + meta bundle | 发布独立；权限最清晰 | 安装三次；版本漂移；共享代码重复 | 备选 |
| D | 一个包 + 三个 subpath 入口（3 行） | 一次安装；每工具独立配置/开关；权限最清晰 | 配置行多；UI 显示三行 | A 的变体，适合需要 UI 独立开关时 |

**推荐 A**：一个 bundle 包、一个插件行、一个 `apply`，内部注册三个工具；配置 `domains` 可只启用其中几个。若用户要求「每个工具可在插件管理器单独开关」，改用 D：同一包导出 `./plugin-check`、`./security-audit`、`./session-health` 三个入口，`cordis.patch.yml` 插入三行，共享 core 不变。

### 7.3 推荐架构

```text
dsh-runtime-doctor/
├─ package.json                 # @omdsh-dev/dsh-runtime-doctor, type module
├─ cordis.patch.yml             # 一个 insert 行（或三个 subpath 行）
├─ README.md
├─ src/
│  ├─ index.ts                  # 一个 apply：按 config.domains 注册 3 个工具
│  ├─ config.ts                 # Schemastery Config
│  ├─ core/
│  │  ├─ fs-safe.ts             # lstat/realpath/containment + capped read
│  │  ├─ redact.ts              # secret regex + HMAC fingerprint + path/url redaction
│  │  ├─ report.ts              # Finding/Check/Report + verdict + sort + truncate
│  │  ├─ budget.ts              # deadline + counters + limits
│  │  ├─ zstd.ts                # 帧扫描（从 session-health 移植）
│  │  └─ compat.ts              # engines/peer/compatibility.json 解析
│  ├─ plugin-check/
│  │  ├─ index.ts               # defineTool('plugin_check')
│  │  ├─ kinds.ts
│  │  ├─ manifest.ts
│  │  ├─ patch.ts
│  │  ├─ build.ts
│  │  └─ rules.ts
│  ├─ security/
│  │  ├─ index.ts               # defineTool('security_audit')
│  │  ├─ config.ts
│  │  ├─ plugins.ts
│  │  ├─ sessions.ts
│  │  ├─ network.ts
│  │  ├─ mcp.ts
│  │  ├─ skills.ts
│  │  └─ rules.ts
│  ├─ session-health/
│  │  ├─ index.ts               # defineTool('session_health')
│  │  ├─ catalog.ts             # ctx.sessionPersistence 优先 + FS fallback
│  │  ├─ deep.ts
│  │  └─ report.ts
│  └─ command/
│     └─ doctor.ts              # 可选 /doctor 命令
└─ tests/
   ├─ fixtures/
   ├─ plugin-check/
   ├─ security/
   └─ session-health/
```

**Config（Schemastery）**：

```ts
interface Config {
  domains?: Array<'plugin-check' | 'security' | 'session-health'>
  pluginCheckRoots?: string[]      // 默认 [exec.agent 工作目录]；无 workingDirectory 服务时回退 process.cwd()
  allowedRoots?: string[]          // security 额外根
  allowedEndpoints?: string[]
  includeSourceScan?: boolean
  detail?: 'summary' | 'standard' | 'full'
  strict?: boolean
  sessionDeep?: boolean
  maxFiles?: number
  maxBytes?: number
}
```

- `pluginCheckRoots` 必须是绝对路径，加载时 realpath + containment；模型传入的 `path` 只能落在这些根内。
- `allowedRoots` 仅管理员配置，模型参数不能扩大。
- `domains` 为空 → 不注册任何工具；默认全部开启。
- 所有配置在 `apply` 时校验，非法值响亮失败（skill 硬规则 4/6）。

**推荐 patch 行**：

```yaml
# cordis.patch.yml
- insert:
    - id: tool-runtime-doctor
      name: '@omdsh-dev/dsh-runtime-doctor'
      config:
        domains: [plugin-check, security, session-health]
```

**package.json 关键字段**：

```json
{
  "name": "@omdsh-dev/dsh-runtime-doctor",
  "version": "0.1.0",
  "type": "module",
  "main": "lib/index.js",
  "types": "lib/types/index.d.ts",
  "exports": {
    ".": { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" },
    "./package.json": "./package.json"
  },
  "files": ["lib", "cordis.patch.yml", "README.md", "LICENSE"],
  "engines": { "dsh": ">=0.2.1-rc.5 <0.3.0", "node": "^22.19.0 || >=24.0.0" },
  "peerDependencies": {
    "@deepseek-ai/cordis": "^4.0.1",
    "@deepseek-ai/dsh-tools": ">=0.2.1-rc.5 <0.3.0"
  },
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } }
}
```

> 如果采用方案 D（三个 subpath 入口），把 `cordis.patch.yml` 改成三行：`@omdsh-dev/dsh-runtime-doctor/plugin-check`、`/security-audit`、`/session-health`，并在 `exports` 增加三个子路径。共享 core 不变。

### 7.4 统一报告契约

```ts
interface ReportEnvelope {
  tool: 'plugin_check' | 'security_audit' | 'session_health' | 'runtime_doctor'
  version: 1
  dshVersion: string
  platform: NodeJS.Platform
  scope: { kind: 'repo' | 'home' | 'sessions' | 'all'; root: string }
  verdict: 'pass' | 'warn' | 'fail' | 'incomplete'
  riskVerdict?: 'pass' | 'warn' | 'fail'
  coverageVerdict?: 'complete' | 'incomplete'
  summary: {
    critical: number; high: number; medium: number; low: number; info: number
    passed: number; skipped: number; errors: number
  }
  findings: Finding[]
  checks: Check[]
  truncated: boolean
  limits: { filesScanned: number; bytesRead: number; findingsDropped: number }
}

interface Finding {
  code: string
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info'
  category: 'manifest' | 'patch' | 'build' | 'config' | 'plugins' | 'sessions' | 'network'
  subject: string
  evidence?: Record<string, unknown>   // 必须已脱敏
  exposure: string
  recommendation: string
  confidence: 'high' | 'medium' | 'low'
  ruleVersion: number
}

interface Check {
  code: string
  state: 'pass' | 'finding' | 'skipped' | 'error'
  subject: string
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info'
  reason?: string
  skipReason?: 'platform' | 'permission' | 'budget' | 'not-applicable' | 'config'
}
```

**判定**：

- `critical/high` → `riskVerdict=fail`；`medium` → strict 时 fail，否则 warn；`low` → warn；`info` → pass。
- `coverageVerdict=incomplete` 当 critical 规则 `error` 或 `skipped(platform|permission)`；`verdict` 优先级 `fail > incomplete > warn > pass`。
- `truncated=true` 不改变 verdict，但必须在报告里显式说明；`skipped`/`error` 不计 pass。
- 无时间戳、无随机顺序；fingerprint 用进程内随机 HMAC，单次报告内稳定、跨报告不可关联。

**输出分档**：

| 档位 | 内容 | 大小上限 |
|---|---|---|
| `summary` | verdict + summary + top 10 findings | 8KB |
| `standard` | 全部 findings + checks 统计，不含逐条 check | 64KB |
| `full` | 全部 findings + checks | 256KB（可配置） |

默认 `standard`；`security_audit` 默认 `summary`（安全报告最大，先给结论和 top findings），需要逐条时再传 `detail: 'standard'|'full'`。

### 7.4.1 非功能规格（NFR）

| ID | 要求 | 验收 |
|---|---|---|
| NFR-01 | 只读：不写文件、不建目录、不删除、不改 mtime | 扫描前后全文件哈希/mtime 不变；构建产物无写 API |
| NFR-02 | 零子进程、零网络 | 构建产物静态扫描无 `child_process`/`net`/`http`/`fetch`；运行时 mock 无 spawn |
| NFR-03 | 路径围栏：`lstat → realpath → containment`，拒绝 symlink/junction | 路径逃逸 fixtures 全部拒绝；模型参数不能扩大 root |
| NFR-04 | 脱敏：secret 只输出类型/长度/HMAC fingerprint/path/line | canary secret 不出现在 stdout/报告/错误/日志 |
| NFR-05 | 确定性：稳定排序、无时间戳、无随机路径顺序 | 同输入两次报告字段顺序一致；fingerprint 仅单次报告内稳定 |
| NFR-06 | 预算：文件/字节/findings/时间上限；超限 `truncated` | 1000 会话/200 插件文件/大文件 fixtures 不 OOM、不超时 |
| NFR-07 | 兼容：`engines.dsh` 限定 0.2.x；不 import 私有 `src/*` | `evaluatePluginCompatibility` 通过；下一 rc 集成测试通过 |
| NFR-08 | 平台：win32/linux/macOS；Windows ACL 明确 `skipped(platform)` | 三平台 CI；Windows 不伪造 complete |
| NFR-09 | 测试：单元 + 集成 + 真实 fixture | `typecheck`/`test`/`build` 全绿；关键规则有正反用例 |
| NFR-10 | 打包：一次安装、`--dump-config` 可见、卸载干净 | 隔离 profile 安装/卸载验收 |

### 7.5 三个工具的规格

#### 7.5.1 `plugin_check`

| 项 | 规格 |
|---|---|
| 参数 | `action: 'check'\|'scan'\|'schema'`；`path?: string`（必须在 `pluginCheckRoots` 内，默认 agent 工作目录）；`strict?: boolean` |
| 输出 | `RepoReport` 对象（不再返回 JSON string） |
| 规则 | 复用旧 39 个 code（移除 hub 的 `not-in-hub`/`hub-skipped`），新增 0.2 规则：`engines.dsh`、peer 成对、`dsh.bundle.patch` 数组、`prepare`、`allowBuilds`、`compatibility.json`、官方 scope |
| 形态 | registry/skill/collection/bundle/tool-bundle/infra/unknown，修正优先级 |
| 超时 | `check` 5s，`scan` 30s；`scan` 最多 50 个仓库，截断显式返回 |
| 安全 | 零子进程/零网络；无 hub；所有读取走 `core/fs-safe` |

#### 7.5.2 `security_audit`

| 项 | 规格 |
|---|---|
| 参数 | `action` 六值；`root?`；`profile?`；`strict?`；`detail?`；`includeSourceScan?` |
| 输出 | `ReportEnvelope`，含 `findings/checks/summary/riskVerdict/coverageVerdict` |
| 规则 | 复用 35 条，新增：`compatibility.json`、`allowBuilds`、官方 scope、MCP、skills/hooks、webserver、日志/spill、`.imported` |
| 数据源 | `$DSH_HOME` + `profiles/*` + 可选 `ctx.get('pluginManager')` 的 `listPlugins/listBundles` |
| 超时 | 单 action 10s，report 30s；signal 全程传播 |
| 安全 | 只读；零子进程/零网络；所有读取走 `core/fs-safe`；secret 只输出 fingerprint；路径/URL/source 全部脱敏 |
| 覆盖 | `skipped/error` 不计 pass；Windows ACL 明确 `skipped(platform)`，不伪造 complete |

#### 7.5.3 `session_health`

| 项 | 规格 |
|---|---|
| 参数 | `action: 'scan'\|'file'\|'stats'`；`path?`；`deep?`；`detail?` |
| 输出 | `HealthReport` 对象 |
| 数据源 | 优先 `ctx.get('sessionPersistence')?.list()`；FS fallback 仅枚举 stray/无法解析文件 |
| 规则 | v3/v4/plaintext；missing/empty/not-zstd/invalid-magic/torn/reserved/bad-header/empty-session/oversized/interrupted/stray/deep-* |
| 深度 | 用 `sessionPersistence.open(id,'read')` 读取验证后的事件；统计 turn/tool/seq；区分可恢复 torn tail 与不可恢复损坏 |
| 帧扫描 | 全 frame；FCS 可选；逐帧 checksum 校验；预算 16MB 压缩/64MB 解压/20 万事件 |
| 超时 | `scan` 15s，`file` 5s；大目录先 `list()` 再按需深读 |

**命名冲突**：三个工具名与旧插件相同；安装统一插件前必须先 `dsh plugin --profile <p> remove` 旧三个包，否则 `ctx.tools.register` 会因同名工具冲突（DSH 的 tool registry 在 scope 内拒绝重复名）。README 要写清迁移步骤。

### 7.6 迁移路线

| 阶段 | 内容 | 产出 | 预估 |
|---|---|---|---:|
| Phase 0 | 新建单仓/单包骨架；共享 core（fs-safe/redact/report/budget/zstd）；Config；测试 fixtures | `npm run typecheck`/`test`/`build` 通过；最小 `plugin_check` 工具能注册 | 2 人日 |
| Phase 1 | 移植 session-health；接 `sessionPersistence.list()`；v4/v3；真实会话测试 | `session_health` 在本机 118 v4 + 19 v3 上正确报告；只读哈希不变 | 2–3 人日 |
| Phase 2 | 移植 plugin-check；0.2 清单规则；移除 hub；scan 预算 | 对 8 个真实插件仓库 + 坏 fixtures 给出预期 verdict | 3–4 人日 |
| Phase 3 | 移植 security-audit；config patch 扫描；compatibility/allowBuilds/MCP/skills/webserver；修 P0/P1 | `security_audit report` 在假 home + 真实 home 输出正确；canary 不泄漏 | 4–6 人日 |
| Phase 4 | 统一报告；`/doctor` 命令；打包；安装到隔离 profile；文档 | `dsh plugin add` + `--dump-config` + 三工具实调；卸载干净 | 2–3 人日 |
| 合计 | | | **13–18 人日**（最小可用 7–9） |

> 如果只做「0.2 可运行」而不补 MCP/skills/hooks/`/doctor`，可压到 7–9 人日；上面的 13–18 包含 6.5 的 P1 功能。

### 7.7 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| security 规则误报/漏报 | 用户不信任报告 | 规则分级；`capability` 不裁定恶意；`skipped/error` 不计 pass；fixtures + 真实 home 回归；报告 `ruleVersion` |
| 路径围栏/TOCTOU | 审计器读越界/被诱导 | 所有读取统一 `fs-safe`；`lstat→realpath→containment`；拒绝 symlink/junction；可选 `O_NOFOLLOW`；测试 adversarial fixtures |
| 敏感信息泄漏 | 报告/日志/错误消息带 secret | 统一 `redact`；canary tests；输出前扫描；错误消息只带 code/路径；不写文件 |
| 输出过大 | 模型上下文爆炸 | `summary/standard/full`；默认 64KB；`truncated`；findings 上限 |
| 上游 API 漂移 | 0.2.x 后续 rc 破坏 | `engines.dsh` 限定 `<0.3.0`；CI 对 0.2.1-rc.5 + 下一 rc 做集成测试；不 import 私有 `src/*` |
| 单包发布耦合 | 一个域 bug 阻塞全部 | 内部模块边界；三个工具独立测试；必要时切 subpath 入口；语义化版本 |
| Windows ACL 不支持 | coverage 永远 incomplete | 明确 `skipped(platform)`；文档说明；可选只读 ACL 查询；不伪造 pass |
| 供应链 | 插件自身被投毒 | `@omdsh-dev` scope；无 install script；锁文件；依赖最小化；发布 provenance |

### 7.8 验收标准

1. **安装**：在 DSH 0.2.1-rc.5 隔离 profile 中 `dsh plugin --profile test add github:omdsh-dev/dsh-runtime-doctor#<sha>` 成功，无需 `allow-version`。
2. **配置**：`dsh --profile test --dump-config` 出现 `tool-runtime-doctor` 行；`dsh --profile test --dump-config` 不含旧三个 row。
3. **工具**：模型可调用 `plugin_check`/`security_audit`/`session_health`；三者输出符合各自 schema；`plugin_check` 对坏 fixtures 返回预期 code；`security_audit` 对假 home 返回预期 findings；`session_health` 对真实 v4 会话返回 `scanned > 0`。
4. **只读**：扫描前后对目标目录做全文件哈希/mtime 对比，无变化；无 `writeFile`/`mkdir`/`rm` 路径。
5. **无子进程/网络**：构建产物静态扫描不含 `child_process`、`net`、`http`、`fetch`、`gh`、`git` 调用；运行时用 mock 断言无 spawn。
6. **脱敏**：canary secret（`sk-...`/PEM/`dsh_...`）不出现在 stdout、报告、错误消息、日志；只出现 fingerprint/长度。
7. **覆盖**：critical 规则 `skipped(platform)` 时 `coverageVerdict=incomplete`；非 critical `not-applicable` 不误报 incomplete。
8. **性能**：1000 个会话 `scan` < 15s；200 个插件文件 `security report` < 30s；单文件 >1MiB 不整读。
9. **测试**：`npm run typecheck`、`npm test`、`npm run build` 全绿；至少覆盖 0.2 兼容门禁、v4/v3 会话、patch 数组、config patch、canary 脱敏、路径逃逸。
10. **卸载**：`dsh plugin --profile test remove @omdsh-dev/dsh-runtime-doctor` 后 row 消失，无残留工具。

### 7.9 最终建议

- **Go**：整合可行，且比维护三个 0.1.5 插件更可持续。
- **一个包、三个工具、共享 core**：包名 `@omdsh-dev/dsh-runtime-doctor`；版本 `0.1.0`；`engines.dsh: ">=0.2.1-rc.5 <0.3.0"`。
- **先做 session-health + plugin-check，再做 security-audit**：前者验证 v4/文件系统，后者最敏感、规则最重。
- **不要保留旧三个包**：安装前先卸载；README 给迁移步骤；旧包名不要再用 `@deepseek-ai/`。
- **Hub 检查不进入统一插件**：优先零子进程/零网络；`not-in-hub`/`hub-skipped` 两个 code 移除。
- **不要做单工具 15 action**：模型选择准确率优先；`/doctor` 只作为人类命令，不作为模型工具。
- **把安全边界写进契约**：只读、零子进程、零网络、全路径围栏、canary 脱敏测试；这既是功能，也是这个插件存在的理由。

## 8. MVP 实现状态（2026-11-05）

实现位置：`plugins/dsh-runtime-doctor`。运行时只依赖 `@deepseek-ai/schemastery`（`Config` schema）；`npm run build` 生成自包含 `lib/`（纯 JS 复制，不做转译），使用原始 JSON-Schema ToolDefinition（与 MCP 工具同形），避免 `plugins/` link 模式下的 peer 解析问题。

### 8.1 已完成

| 项 | 状态 |
|---|---|
| `plugin_check` | manifest、`dsh.bundle.patch` string/string[]、patch insert 行/重复 id/core row、入口/`files`、peer/`engines.dsh`、兼容性、构建陷阱基础项、README 安装文档；当前 31 个规则项，完整 39 项见 §7.5.1 |
| `security_audit` | 0.2 profile patch 扫描、`settings.yaml.imported`、`compatibility.json`、`allowBuilds`、凭据元数据、插件来源/安装脚本/官方 scope、会话结构、网络配置、`logs/` 秘密扫描、`skills/` frontmatter/重名/脚本能力、MCP client 行扫描；当前 43 条规则 |
| `session_health` | v3/v4 `session.v*.jsonl.zstd`、`.jsonl`、stray、torn/空/保留位/单帧过大、deep 事件统计 |
| 配置 | Schemastery `Config` schema（默认值在 schema 内）；`domains`、`pluginCheckRoots`、`allowedRoots`、`allowedEndpoints`、`detail`、`strict`、`sessionDeep`、预算字段 |
| 打包 | `npm run build` 生成自包含 `lib/`；`main`/`types`/`exports` 指向 `lib`；`files` 只含 `lib` 与 patch/文档；`prepare`/`prepack` 自动构建 |
| 测试 | 11 个 Node 测试通过（10 个核心/工具 + 1 个 build smoke） |

### 8.2 验证记录

| 验证 | 结果 |
|---|---|
| `npm run build` | 生成 `lib/index.js`、`lib/index.d.ts`、`lib/src/{core,tools}/*.js` |
| `npm test` | 10 core tests + 1 build smoke passed |
| `npm run check` | 12 个 `lib`/脚本/测试文件 `node --check` 通过 |
| `plugin_check` 自检 | `verdict=pass`，20/20 checks |
| 真实会话扫描 | `scanned=140`，`frames≈19k`，`errors={}` |
| 真实单会话 deep | 40 frames，81 events，`headerValid=true`，`interruptedTurns=0` |
| 真实 config 扫描 | 4 medium（`install-build-approved` ×3、`legacy-settings-imported`），无 secret 泄漏 |
| 真实 plugin 扫描 | 1 medium（`@local/hide-harness-identity` 的 `link:`），无重复 id 误报 |
| 隔离 profile 安装 | `dsh plugin --profile doctor-test add ...` 成功；另建 `doctor-build` 用构建后的 `lib/` 重新安装并成功 `--dump-config` |
| tarball 安装 | `npm pack` 生成 67.2KB tarball；`doctor-tarball3` 安装成功，`@deepseek-ai/schemastery` 依赖落盘，`--dump-config` 出现插件行 |
| `--dump-config` | 出现 `tool-runtime-doctor` 行与三个 domains |
| profile 启动 | `--help` exit 0，stderr 无插件加载错误 |
| 模型实际调用（mock） | headless + 本地 mock Messages endpoint 通过；工具列表含三个工具，`plugin_check schema`、`security_audit rules`、`session_health stats` 三次 tool result 均回传，stdout=`all three tools returned results` |
| 真实模型调用 | **未验证**：隔离 profile 没有真实模型 API key；mock 已覆盖 schema/execute/render 链路 |
| logs/skills 扫描 | 测试 fixture 检出 `secret-in-log`、`skill-duplicate-name`、`skill-script-capability`、`mcp-plaintext-external`、`mcp-auth-header`，无 secret 泄漏；真实 `~/.dsh/skills` 扫描 3 个技能，报 1 个 `skill-script-capability`（`hn-collect/scripts/collect.mjs`） |

### 8.3 暂缓

- `plugin_check` 的 `tsconfig.extends` 解析、`lib-layout`、`types-path`、`implicit-node-types` 等细项。
- `security_audit` 的 hooks、逐文件 Windows ACL、可选 `ctx.get('pluginManager')` 权威 inventory（当前用 profile `package.json` + `node_modules` 实体扫描）。skills 已覆盖 frontmatter/重名/脚本能力，logs 已覆盖秘密扫描，MCP client 行已覆盖命令/URL/headers。
- `session_health` 的 `sessionPersistence.open()` 完整事件校验（当前 deep 为 `node:zlib` 逐帧解码）。
- `/doctor` 命令。
- hub 收录检查（已决定移除）。

## 9. 附录

### A. 旧插件 0.2 兼容性实测

对三个 `package.json` 调用 DSH 0.2.1-rc.5 的 `evaluatePluginCompatibility(manifest, {}, '0.2.1-rc.5')`：

```json
{"name":"@omdsh-dev/dsh-plugin-check","version":"0.1.0","runtimeVersion":"0.2.1-rc.5","requirements":{"@deepseek-ai/dsh-invariants":">=0.0.1-rc.1 <0.2.0","@deepseek-ai/dsh-tools":">=0.0.1-rc.1 <0.2.0"},"exempted":false}
{"name":"@deepseek-ai/dsh-security-audit","version":"0.0.1","runtimeVersion":"0.2.1-rc.5","requirements":{"@deepseek-ai/dsh-invariants":">=0.0.1-rc.1 <0.2.0","@deepseek-ai/dsh-tools":">=0.0.1-rc.1 <0.2.0"},"exempted":false}
{"name":"@deepseek-ai/dsh-session-health","version":"0.0.1","runtimeVersion":"0.2.1-rc.5","requirements":{"@deepseek-ai/dsh-invariants":">=0.0.1-rc.1 <0.2.0","@deepseek-ai/dsh-tools":">=0.0.1-rc.1 <0.2.0"},"exempted":false}
```

### B. 0.2 关键源码证据

| 事实 | 证据 |
|---|---|
| 兼容门禁优先 engines/peer | `packages/boot/app-boot/src/plugin-compatibility.ts:55-100` |
| profile 加载跳过不合规 bundle | `packages/boot/app-boot/src/profile.ts:750-765` |
| 行级 preflight 禁用不合规插件行 | `packages/boot/app-boot/src/compatibility-preflight.ts:97-120` |
| `compatibility.json` 精确豁免 | `packages/boot/app-boot/src/profile-compatibility.ts:10-60` |
| `dsh.bundle.patch` string\|string[] | `packages/util/package-manifest/src/types.ts:69-73` |
| `allowBuilds` | `packages/boot/plugin-manager/src/build-approval.ts:24` |
| settings 迁移 | `packages/settings/settings/src/index.ts:238-260` |
| 配置文档 = profile patch | `packages/boot/config-editor/src/index.ts:34` |
| v4 会话版本 | `packages/core/session/src/types.ts:90` |
| v4 文件名 | `packages/session/session-format/src/filename.ts:14-16`、`session-persistence-jsonl/src/format.ts:58-60` |
| sessionPersistence.list | `packages/session/session-persistence/src/index.ts:50-60,203` |
| 内建 torn-tail 修复 | `packages/session/session-persistence-jsonl/src/index.ts:1452`、`storage.ts:328-330` |
| open turn closers | `packages/core/session/src/repair.ts` |
| `defineTool` output 必需 | `packages/core/tools/src/index.ts:224-229` |
| `timeoutMs` 协作式 | `packages/core/tools/src/index.ts:264-267` |
| `JsonValue` 从 util-values 导入 | `packages/core/tools/src/index.ts:16` |
| `dsh-invariants` 移除 | `docs/upgrade-guide/v0.2.0-rc.2/remove-runtime-invariants/guide.md` |
| webserver 拒绝通配绑定 | `packages/host/webserver/src/index.ts:78-100` |

### C. 会话扫描实测

本机 `~/.dsh/sessions` 快照：

```text
session.jsonl.zstd        : 1
session.v3.jsonl.zstd     : 19
session.v4.jsonl.zstd     : 118
```

旧 `dsh-session-health/lib/files.js` 的 `enumerateSessions` 只返回 1 个文件；旧 `lib/zstd-scan.js` 对单个 v4 文件能正确扫描 40 帧（帧扫描器本身可用），但枚举层已失效。结论：**帧扫描内核可复用，文件发现层必须重写**。

### D. 术语

| 术语 | 含义 |
|---|---|
| bundle | 带 `dsh.bundle.patch` 的 npm 包，profile 的一个配置层 |
| profile | `$DSH_HOME/profiles/<name>`，由有序 bundle 列表 + 用户 patch 组成 |
| tool-bundle | 注册模型工具的 bundle |
| finding | 一条风险/问题记录 |
| check | 一条规则的执行结果（pass/finding/skipped/error） |
| coverage | 规则覆盖是否完整；skipped/error 不计 pass |
| canary | 测试用假 secret，用于验证脱敏 |

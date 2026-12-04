# DSH 升级专项

本文件只在升级对象是 DeepSeek Harness（DSH）时加载。通用门禁仍全部适用；这里补 DSH 特有的安装形态、版本矩阵、插件生态、数据与平台约束。

## 1. 先确定升级的是哪一层

DSH 不是单一版本号，至少四层各自版本化：

- **运行时/CLI**：`@deepseek-ai/dsh` 包，`dsh --version` 只能证明这一层。
- **桌面壳**：Electron 应用版本与内置运行时版本是两件事；桌面更新通道也可能独立。
- **Profile**：`~/.dsh/profiles/<profile>/package.json` 的 bundles、`pnpm-lock.yaml`、`cordis.patch.yml`；插件管理器可独立更新。
- **插件/扩展**：第三方 bundle 自己的版本、`engines.dsh`、peer deps、React peer。

先写“这次升的是哪一层、哪些层不动”，再谈版本号。把 `dsh --version` 当成全部版本是常见误判。

长期策略：稳定通道用于日常工作；预发布版本放独立 `DSH_HOME`、独立 profile、独立端口试验。不要把唯一的工作环境升级到 alpha。

## 2. 版本矩阵

| 组件 | 当前 | 目标 | 证据 |
|---|---|---|---|
| 运行时/CLI | 精确版本 | 精确版本 | `dsh --version`、`npm view` |
| 桌面壳 | 精确版本 | 精确版本 | 应用关于页/安装包 |
| Node | 精确版本 | 满足 `engines.node` | `node -v` |
| 包管理器 | 精确版本 | 满足仓库要求 | `pnpm -v` / `npm -v` |
| Profile bundles | 每个版本 | 每个版本 | `package.json` + lockfile |
| 插件/扩展 | 每个版本 | 每个版本 | `package.json` |
| 数据格式 | 当前格式版本 | 目标格式版本 | 会话 header / 存储 schema |

目标版本必须真实存在：`npm view @deepseek-ai/dsh dist-tags`、`gh release list`、`git ls-remote --tags origin 'refs/tags/dsh-v*'` 三处对齐。只有 `alpha`/`rc` 时，按预发布处理，不能写成“稳定版”。

## 3. 变更面地图

1. 列出从 `v<from>` 到 `v<to>` 之间经过的每个相邻版本；每一段读 `docs/upgrade-guide/v<version>/` 下的 guide（源码 checkout 直接读目录；安装版读 `docs/upgrade-guide/README.md` 的索引）。
2. 把每篇 guide 映射到你的版本矩阵：它改的是运行时、profile、插件、数据格式、配置键、slot/DOM、工具名中的哪一个。
3. 只保留触及你实际使用的表面；但**触及数据、权限、启动、插件加载的条目不能跳过**。
4. 统计版本距离：release 数、commit 数、guide 数。跨 minor 或数百 commit 时，按相邻版本逐级升级，不一步到位。

## 4. 插件与自有契约

### 4.1 插件兼容矩阵

对每个已装 bundle 读取 `package.json`：

- `engines.dsh` 是否覆盖目标版本；注意预发布版本的 semver 语义——`>=0.2.2 <0.3.0` 这类范围默认不包含 `0.2.3-alpha.3`，不能想当然。
- `peerDependencies` 中的 `@deepseek-ai/dsh-*` 范围、`react` / `react-dom` 范围。
- 是否使用目标版本移除或改名的 API：`ctx.sessionQuery.inspectSession`、`ctx.tools` 执行器注册、`working_directory` 工具、`office_*` 工具、`settings.general.item`、`ui-slots` / `ui-primitives` / `ui-dockkit` 子路径、slot 的 DOM 结构假设。
- 每个插件给出一个决策：**keep / upgrade / pin / disable**；没有决策就是红。

### 4.2 自有契约扫描

升级会改的不只是第三方代码，还包括你自己的：

- `~/.dsh/skills/` 下的 SKILL.md：工具名、slash 命令、配置键、路径假设；
- `~/.dsh/.agent-presets/` 与 profile 的 `cordis.patch.yml`：preset、bundle、插件配置键；
- `AGENTS.md` / `CLAUDE.md`：提到的工具、命令、目录约定；
- 自动化任务与脚本：调用的 CLI、HTTP API、工具名。

用 grep 找变更清单里的旧名字；每命中一处，确认新名字或迁移路径。命中但未确认 = 红。

## 5. 数据与迁移

### 5.1 备份范围

- `~/.dsh/sessions`：会话日志，常见为 `.session.v4.jsonl.zstd`；zstd 可能是多帧，**只解第一帧的扫描不算可读性证明**。
- `~/.dsh/storages`：JSON / SQLite 存储、投影缓存、定时任务等。
- `~/.dsh/profiles/<profile>`：`package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`node_modules` 快照或可重建清单。
- `~/.dsh/skills`、`~/.dsh/.agent-presets`：自建技能与预设。
- `~/.dsh/.credentials.yaml`：凭据；备份加密、限权、日志脱敏。
- `~/.dsh/dsh-market`：市场缓存；可选，但记录版本。
- 旧二进制 / 旧安装包 / 旧 tarball：回滚时 npm 上的版本可能已被撤回。

### 5.2 静默

多个 DSH 实例可能共享同一个 `~/.dsh`。备份前：

- 停掉所有实例与端口监听；
- 暂停定时任务、排空后台 job；
- 确认没有写入者（文件 mtime、句柄、日志）；
- 从停止状态做备份，不要在运行中复制 SQLite/WAL 或正在写的 zstd。

### 5.3 恢复与降级

- 备份留 `sha256` 清单；恢复后用 `sha256sum -c` 校验。
- 用**旧版本**打开恢复副本，读最老与最新记录各若干条。
- **降级演练**：让目标版本在副本上完成一次数据迁移，再用旧版本打开该副本。读不出 = 不可逆迁移，记录 point of no return；此后“回滚”只能是恢复备份，不是降级。
- 回滚命令要包含：旧运行时/旧安装包、profile 的 `package.json` 与 lockfile、插件版本、启动参数。

## 6. 运行时与平台

- Node 必须满足目标包的 `engines.node`；差一个 patch 也可能被 npm/DSH 拒绝。
- 包管理器版本与仓库要求一致；源码升级要重新安装依赖并重建 native 模块。
- Windows 额外检查：沙箱 ACL / 完整性标签、PowerShell 版本、`node-pty` 等 native 产物；升级后重跑一次“工作区外写入必须失败”的边界测试。
- 磁盘：安装体积可能远大于包本身（依赖重复、native 缓存）；预留 ≥ 2×（安装 + 备份）。
- 端口/多实例：隔离测试用独立端口与独立数据目录，不要碰生产实例。

## 7. 隔离实测

用真实数据的副本，side-by-side：

1. 独立 `DSH_HOME` 副本、独立 profile、独立端口；旧安装保持不动。
2. 启动无错；新建一次操作成功。
3. 打开最老与最新的存量会话，可读且能继续。
4. 配置页有值；登录/凭据仍可用；定时任务仍在。
5. 跑一次真实 agent 任务：工具调用、skill 加载、subagent、compaction / MCP（若在用）。
6. 每个客户端扩展渲染无错：侧栏、市场、UI 插件、第三方面板。
7. 沙箱边界：工作区外写入必须失败；审批行为符合预期。
8. 失败注入：错 Node 版本、只读数据目录、端口冲突、坏配置、迁移中途 kill；确认安全网生效、数据未被消耗。
9. 性能：启动时间、N 轮后内存、最大会话打开时间，与旧版对比。

## 8. 回滚与观察

- 冻结插件自动更新与市场更新，锁定所有 bundle 版本。
- 保留旧运行时/旧安装包/旧 tarball，保留 profile lockfile。
- 回滚截止点 = 首次不可逆迁移之前；之后回滚 = 恢复备份。
- 观察窗至少 72 小时或 N 个真实会话；指标：crash、OOM、工具错误、登录失败、插件错误、会话加载失败。
- 决策记录：目标 commit、报告日期、有效期、批准人、下次复审。

## 9. DSH 专属红线

任一命中 → 不可升：

- 目标版本只存在于 alpha/beta/rc，且没有书面的预发布风险接受；
- Node 低于目标 `engines.node`；
- 任一在用 bundle 的 `engines.dsh` / peer deps 不覆盖目标；
- 存在未修复的安全公告，影响沙箱、权限、凭据或数据；
- 会话/存储迁移不可逆，且没有完成降级演练；
- 没有旧二进制/旧安装包/旧 tarball，或没有可校验的备份；
- 没有在真实数据副本上完成首启与冒烟。

## 10. 证据命令

```sh
# 版本与通道
npm view @deepseek-ai/dsh dist-tags
npm view @deepseek-ai/dsh@<to> version engines dependencies
gh release list --limit 20
git ls-remote --tags origin 'refs/tags/dsh-v*'

# 运行时
node -v
pnpm -v

# 数据规模与格式
du -sh ~/.dsh/sessions ~/.dsh/storages ~/.dsh/profiles ~/.dsh/skills
find ~/.dsh/sessions -name '*.session.v4.jsonl.zstd' | wc -l

# 插件矩阵（在 profile 目录执行）
node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));for(const b of p.dsh.profile.bundles){const j=JSON.parse(fs.readFileSync('node_modules/'+b+'/package.json'));console.log(b,j.version,j.engines&&j.engines.dsh,JSON.stringify(j.peerDependencies||{}))}"

# 配置默认值对比
dsh --profile <profile> --dump-config > before.yml
# 升级后
dsh --profile <profile> --dump-config > after.yml
diff -u before.yml after.yml
```

命令里的 `<profile>`、`<to>` 按实际替换；不要在生产实例运行时做备份或迁移。

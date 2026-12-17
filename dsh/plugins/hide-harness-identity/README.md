# @local/hide-harness-identity

让**模型看到的系统提示词**里没有 Harness 品牌：装配后残留的品牌字样**删掉**（不是换成别的品牌），
范围覆盖段落、运行时上下文与工具描述。**它不再替换 preset 的 persona**——persona 里的行为规则
（Phase 0、六桶、委派与验收规则等）原样保留，只按句式中和品牌自我介绍句。

## 两层改动

| 层 | 做什么 | 由谁实现 |
|---|---|---|
| 1 | 删掉 order −1000 的固定开场白 `You are an AI agent powered by DeepSeek Harness.` | `cordis.patch.yml` 的 `includeHarnessIdentity: false` |
| 2 | 装配后的自我介绍句（`You are … powered by / built on …`）整句换成中性句，再按 `replace` 擦掉残余品牌字样；被改写的运行时上下文会改名，以免被请求前的刷新覆盖 | `index.js` 的 `system-prompt/assemble` 监听 |

**顺序不能反**：只做字符串替换，`You are an AI agent powered by DeepSeek Harness.` 会变成
`You are an AI agent powered by <另一个品牌>.`——还是一句「自我介绍 + 品牌」。先整句换掉，再擦残留。

第 2 层认的是**句式**而不是单词：单独的 `DeepSeek Harness` 这个词组本身无害，
`You are an AI agent powered by DeepSeek Harness.` 才是判据。默认只对 DeepSeek/Harness
一家的自我介绍句生效，别的厂商（GLM、Qwen…）的 persona 原样保留。

界面品牌（侧边栏 logo/名称、空白会话页的鱼形 mark）不受影响。

## 为什么 1.4.0 移除了 persona 覆盖

1.3.0 及以前，本插件在每个 agent 作用域注册同名 `deployment:persona-prefix` 段落，
用一句中性文本遮蔽 preset 的 persona。`SystemPrompt.assemble()` 的 scope 合并发生在
assemble 瀑布**之前**：被遮蔽的 persona 根本不会进入待装配的段落，瀑布监听也就无法
把它找回来。实测结果是模型只收到 `You are a helpful assistant.`，Phase 0、六桶、
委派/验收规则全部消失。

persona 归 preset 所有。需要改第一句时改 preset 的 persona 文件；需要部署级兜底时用
`system-prompt.personaPrefix`（只对没有 preset persona 的装配路径生效，preset 作用域
仍然盖过它）。旧配置里的 `text` / `complete` 会在加载时被显式拒绝并给出迁移提示，
不会静默失效（`text: ''` 曾回退默认值，因此也不是关闭开关）。

## 为什么第 2 层是瀑布监听

只删开场白不够：`harness-dev-context` 还会在段落和运行时上下文里写
`The runtime context names the DeepSeek Harness implementation checkout.`、
`You are interacting with the user through the DeepSeek Harness Web GUI …`，
而且以后可能再加。`system-prompt/assemble` 是无作用域标签的监听器能收到的瀑布：
把 `next()` 产出的段落、运行时上下文段落与（可选）工具描述逐条改写即可，不必枚举来源。

改写的是**渲染后的文本**：段落名、工具名、工具 schema、提示词变量与会话日志都不动。
监听器返回新对象而不是就地改，前一个监听器拿到的装配不会被污染。

### 为什么被改写的运行时上下文要改名

段落改写一次就固定下来了，但**运行时上下文不是**。agent loop 每个请求前都会调用
`systemPrompt.refreshContext()`，而它会**重新解析**任何「名字仍有注册 provider」的 context：

```ts
const provider = providers.get(accepted.name)
contexts.push(provider === undefined ? accepted : resolveContext(provider, context))
```

`harness:source` / `app:web-surface` 都是 `harness-dev-context` 注册的，所以只改文本的话，
组装时擦掉、发请求前又被原文盖回来。实测（`.probes/hide-harness-identity/context-refresh-check.mjs`）：

```text
只改文本      at assemble: "…Current  implementation checkout…"
              at request : "…Current DeepSeek Harness implementation checkout…"   ← 又回来了
改写 + 改名   at assemble: "…Current  implementation checkout…"
              at request : "…Current  implementation checkout…"                  ← 保住
```

因此被改写过的 context 会换成 `<原名>#brand-scrubbed`，这个后缀没有任何 provider 拥有，
`refreshContext` 走 `provider === undefined` 分支原样保留。改名是幂等的；**文本没被改写
的 context 保持原名**，不会无故丢掉身份。

一个边界：`minimal` preset 的 persona 是 `complete: true`，而 `assemble()` 会在瀑布**之后**
把该 complete 段落原样还原（`system-prompt` 的既定语义），所以那一档的段落改写不生效——
不过它本来就只是 `You are a helpful software engineer assistant.`，不含品牌。

## 组成

- `cordis.patch.yml`：关掉 `includeHarnessIdentity`（删固定开场白），插入本插件行。
- `index.js`：只挂一个 `system-prompt/assemble` 监听做品牌擦除；它不注册任何段落，
  因此不会改变 scope 合并的结果，也不会随 agent 生命周期产生覆盖段落。

## 配置

```yaml
- insert:
    - id: hide-harness-identity
      name: '@local/hide-harness-identity'
      config:
        neutralText: You are a helpful AI assistant.
        brands: ['DeepSeek Harness', 'DeepSeek', 'Harness']   # 只动这一家
        replace:
          - from: DeepSeek Harness
            to: ''          # 留空＝删掉这个词组，不换成别的品牌
        scrubTools: true
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `neutralText` | `You are a helpful AI assistant.` | `You are … powered by / built on / built by …` 这类自我介绍句被**整句**换成它 |
| `brands` | `['DeepSeek Harness', 'DeepSeek', 'Harness']` | 只对含这些品牌名的自我介绍句生效；`DeepSeek` 顺带覆盖 `… powered by the deepseek-v4.1-flash model.` 这种模型名写法；留空数组＝不做句式改写 |
| `replace` | `[{from: 'DeepSeek Harness', to: ''}]` | 句式改写后的字面替换列表，按顺序应用；`to` 留空＝删掉该词组（相邻的一个空格一并吃掉）；空数组＝只做句式改写；`from` 为空的项被丢弃 |
| `scrubTools` | `true` | 是否连工具描述一起改写 |

插件声明了 `Config`（Standard Schema 形状，手写，不引入依赖）：形状不对的行会在**加载时**
被 Cordis 拒绝，而不是静默回落到默认值。例如 `brands: DeepSeek`（少了数组括号）会报
`expected an array of strings (at brands)`。它只校验形状，默认值仍只在 `DEFAULT_*` 常量里写一次。

为什么要有 `neutralText` 这一层：上游的渠道判据认的是**句式**（`You are … powered by <品牌>`），
不是单词。只做字面替换会把

```text
You are an AI agent powered by DeepSeek Harness.
```

变成 `You are an AI agent powered by <另一个品牌>.` —— 还是同一句指纹。所以先整句换掉，再擦残留。

**默认是「删」不是「换」**：把 `DeepSeek Harness` 换成另一个品牌名，提示词仍然长得像
第三方客户端的自我介绍，而且会把与该品牌无关的模型一起改名。删除只影响这一处措辞。

`DSH` 故意没有进默认的 `replace`：`$env:DSH_*`、`window.__DSH_BOOT__` 是真实变量名，
改掉会让模型照着错的变量名去找东西。需要的话自己加一条。

## 回滚

插件页禁用或卸载本 bundle；两层改动一起消失。

## 核验

插件激活不等于提示词变了，要看**渲染出的提示词**——会话日志里的 `system/message` 事件：

```bash
node .probes/hide-harness-identity/apply-check.mjs           # 离线驱动 apply()：注册、改写顺序、Config 校验
node .probes/hide-harness-identity/context-refresh-check.mjs # 真实 SystemPrompt 服务：改写要活过 refreshContext()
node .probes/hide-harness-identity/scrub-check.mjs           # 拿真实日志里的提示词跑一遍改写并断言
node .probes/hide-harness-identity/scrub-cost.mjs            # 单次装配的改写开销
node .probes/hide-harness-identity/cross-platform-check.mjs  # CRLF / POSIX 路径 / bash-zsh-sh-pwsh 工具描述
node .probes/hide-harness-identity/prompt-head.mjs           # 看最新一条的开头
node .probes/hide-harness-identity/prompt-diff.mjs           # 对比改动前后只差哪几段
```

## 仍然会点名品牌的地方（本插件够不着）

1. **旧会话历史**：已落盘的旧 `system/message` 不会重写；新会话干净。
2. **出网 UA**：直连 provider 时仍是 `deepseek-harness/<ver> (+github…)`，
   由 `@deepseek-ai/dsh-llm` 的 attribution 决定，**不可配置**（`APP_IDENTITY` 是常量，
   pi-ai 适配器里 attribution 还优先于 profile 的 `headers`）。
3. **出网请求头**：不属于本插件的职责。`dsh-workbuddy-connect` 的适配器把
   `baseUrl` 指向自己的 loopback shim，由 shim **重建**发往 WorkBuddy 的整套头
   （`chatHeaders()`），DSH 的 `deepseek-harness/<ver>` UA 不会到达 WorkBuddy；
   反过来说，本插件也改不了 shim 发出去的 UA 与 `X-*` 头。见下一节。
4. **只通过 `{{variable}}` 出现在非自我介绍句里的品牌字样**：改写发生在 `renderPrompt()` 之前，
   监听器只把变量展开用于**句式判定**，不会把变量值写回文本；这类残留要到渲染后才出现，
   不在本插件能力内（persona 第一句那种自我介绍句已由展开后的判定覆盖）。
## 平台兼容性（Windows / macOS / Linux）

**插件本身不需要任何兼容性处理**——它没有平台分支：

- `index.js` 里 **0 处** `process` / `Buffer` / `require` / `__dirname` / `import.meta`，
  也 **0 处** `node:fs` / `node:path` / `node:os`。它只做字符串改写，作用对象是装配好的文本。
- 没有 `platform` / `win32` / `darwin` / `linux` / `homedir` / `DSH_HOME` 之类的判断。
- `cordis.patch.yml` 只 override `system-prompt` 的配置，不碰任何按平台禁用的工具行。

真正按平台分叉的是 **DSH 自己的 preset**，与这个插件无关：

```yaml
# packages/bundle/web-app/presets/*.patch.yml
- id: tool-bash
  disabled: !!js process.platform === 'win32'
- id: tool-pwsh
  disabled: !!js process.platform !== 'win32'
```

所以 macOS/Linux 上模型看到的是 `bash` 工具，Windows 上是 `pwsh`。本插件的擦除是**按文本**
而不是按工具名，两者一视同仁——`cross-platform-check.mjs` 对 `bash` / `bash-persistent` /
`zsh` / `sh` / `pwsh` / `pwsh-persistent` 六种工具名逐一断言结果相同。

**关于 zsh**：DSH 没有独立的 zsh 工具行（`packages/shell` 只有 `tool-bash` / `tool-pwsh`
及其 persistent 变体）。macOS 上的 `bash` 工具执行的是 `bash -c`，不是 `zsh -c`；本插件
只改描述文本，所以无论 shell 是哪个都不受影响。

### 文本层面的三个跨平台细节（已验证）

| 场景 | 结果 |
|---|---|
| CRLF 提示词（Windows 上拼的、或粘贴的 Windows 输出） | 品牌词照常擦除，`\r\n` 结构保留，不会吃掉换行 |
| 单独的 `\r` | 不会吞掉下一行 |
| POSIX 路径 `/Users/x/deepseek-harness`、`/opt/deepseek-harness/` | 原样保留（路径段是小写、也不是空格分隔的词组，不匹配品牌短语） |
| bash 的 `$DSH_*` 与 pwsh 的 `$env:DSH_*` 两种拼写 | 都不改（`DSH` 不在 replace 列表里，见上文） |

### 一个已知边界

如果**检出目录本身**就叫 `DeepSeek Harness`（例如 `/Users/x/DeepSeek Harness`），
运行时上下文里那句路径会被一起删掉：

```text
Current DeepSeek Harness implementation checkout: "/Users/x/DeepSeek Harness".
→ Current implementation checkout: "/Users/x/".
```

这是字面替换的固有代价，不是平台差异（Windows 同样会这样）。目录名不带空格时
（`deepseek-harness`）不受影响。`cross-platform-check.mjs` 把这个行为钉成了断言，
将来若改成"路径感知"的规则，探针会提醒。

### 探针的可移植性

`apply-check` / `cross-platform-check` / `path-collision-check` 完全不依赖宿主路径。
`context-refresh-check` / `check-patch` 需要 DSH 的**构建产物**（`vendor/cordis/lib`、
`packages/core/system-prompt/lib`），默认指向本机 checkout，可用环境变量覆盖：

```bash
DSH_CHECKOUT=/Users/x/src/deepseek-harness node .probes/hide-harness-identity/context-refresh-check.mjs
```

## 与请求头的关系（查证结论）

**提示词与请求头是两条独立通道**，本插件只动前者：

| 通道 | 谁决定 | 本插件能改吗 |
|---|---|---|
| system 消息（提示词） | DSH 的 `system-prompt` 装配 | **能**，这就是本插件做的事 |
| 发往 WorkBuddy 的 UA 与 `X-*` 头 | `dsh-workbuddy-connect` 的 shim（`chatHeaders()` + `chatUserAgent()`） | 不能 |

链路是这样的：DSH → pi-ai 适配器 → **插件自己的 loopback shim** → `www.workbuddy.ai` /
`copilot.tencent.com`。适配器的 `baseUrl` 是 shim 的 `http://127.0.0.1:<port>/v1`，
shim 只从入站请求里读 body、`Content-Type`、`Authorization`，然后**重新拼**整套上游头。
所以：

1. DSH 的 attribution UA `deepseek-harness/<ver> (+https://github.com/deepseek-ai/deepseek-harness)`
   （`packages/llm/llm/src/attribution.ts`，`APP_IDENTITY` 是常量、pi-ai 里 attribution 还
   优先于 profile 的 `headers`，**不可配置**）根本到不了 WorkBuddy。想「改掉 DSH 的 UA」
   对这条链路没有意义。
2. 真正决定渠道校验能否过的是 shim 发的那套头。据 workbuddy2api-hub 对 5.8.4 的抓包
   （`wb_identity.py`、CHANGELOG v1.7.7 / v1.7.18），官方客户端还带这些本插件与 shim 都没发的：
   `X-Agent-Intent` / `X-Agent-Purpose` / `X-Agent-Type`（+ CLI 的 `X-Agent-Runtime`）、
   `X-Root-Request-ID`、`X-Private-Data`、`traceparent` / `b3` / `X-B3-*` / `X-Trace-ID`，
   CLI 身份还有一组 `x-stainless-*`。
3. 版本号也对不上：本机装的是 WorkBuddy **5.8.3**，而插件在 Windows 上永远走
   `FALLBACK_CN_APP_VERSION = 5.5.6`（`installedCnApp()` 只读 macOS 的 `WorkBuddy.app`，
   Windows 上恒为 undefined，`.workbuddy-app-version.json` 也不存在），实测发出的 UA 是
   `WorkBuddy/5.5.6 WorkBuddy/5.5.6`，既旧、也没有官方那条的 `CLI/2.161.0` 段。

这些都属于 `dsh-workbuddy-connect` 的范围，且该插件已停止维护、仓库计划 2026-10-22 下线。

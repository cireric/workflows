# pi-prompt-refiner

在 Pi 终端中，把一个想法整理成可以交给 AI 执行的提示词。扩展在独立浮窗里起草、澄清和修订，**不执行任务，也不自动发送成稿**。

## 安装

使用 Pi 交互式终端（按 Pi 1.10.0 的接口验证）。将本目录放到以下任一位置，启动 Pi 或执行 `/reload`：

- 全局：`~/.pi/agent/extensions/pi-prompt-refiner/`
- 受信任项目：`.pi/extensions/pi-prompt-refiner/`

也可在 Pi 的 `settings.json` 已有 `extensions` 数组中加入本目录的绝对路径。只选一种加载方式。入口为 `index.ts`，无需单独构建或安装 npm 依赖。

## 快速开始

1. 选择模型，等待主会话空闲，输入 `/prompt-refiner`。
2. 在浮窗中输入想法，例如「只读检查当前项目的安装说明，找出与实际配置不符的命令，给出文件位置和修改建议」。
3. 按 Enter。模型可以直接出稿，必要时才追问。想跳过追问可在输入想法时按 F4。
4. 检查成稿。按 F5 [保存为 Pi 模板](GUIDE.md#保存为-pi-模板)，按 F6 复制，或按 F7 填入空的主输入框，确认后自行发送。

简单任务优先保留原文；复杂任务按需组织背景、职责、步骤、边界和验收条件，不强制使用五个标题。具体输出取决于当前模型。

## 数据边界

默认不附带主会话历史或本地文件。模型请求会包含想法、主动加入的资料，以及本窗口内相关的回答、修订和已有成稿。资料预览和手动编辑本身不调用模型；后续 AI 修订会发送编辑后的正文。请勿选入不希望交给当前模型的内容。

扩展不会自动保存草稿。只有在模板预览页明确确认后，才会把模板写入所选目录。成稿中的附件清单不等于实际文件，需自行提供原件。

## 更多

- [使用指南](GUIDE.md)：快捷键、资料导入、补答、修订和撤销。
- [质量评估](EVAL.md)：使用真实模型检查生成效果。

## 开发与验证

`index.ts` 注册命令，`overlay.ts` 协调浮窗交互与请求生命周期。页面内容见 `views.ts`，终端布局和滚动见 `viewport.ts`。`templates.ts` 校验并写入模板，`sources.ts` 读取资料，`session.ts` 管理会话，`workflow.ts` 定义生成规则与模型协议。

在本目录执行离线测试（使用支持直接运行 TypeScript 和 `node:module` 同步加载钩子的 Node.js，已验证 Node 26）：

```sh
node --test workflow.test.ts session.test.ts sources.test.ts templates.test.ts
```

浮窗回归测试使用实际 Pi Editor，模拟模型和剪贴板。如果 Node 无法直接解析 `@earendil-works/pi-tui`，将 `PI_TUI_ENTRY` 指向本机安装的 `pi-tui` 入口：

```sh
PI_TUI_ENTRY=/path/to/node_modules/@earendil-works/pi-tui/dist/index.js node --test overlay.test.mjs
```

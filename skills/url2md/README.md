# url2md

把一个或多个 HTTP(S) 网页归档为 Markdown，每篇保存为独立文件。`url2md` 用 Playwright 打开网页，提取正文并尽量保留原文、代码块、表格和图片链接，不做摘要或改写。可以直接运行命令行工具，也可以按 [SKILL.md](SKILL.md) 交给 Agent 使用。

- **单篇归档**：适配微信公众号、知乎、简书、Bilibili 专栏、少数派、Reddit 和 X/Twitter。其他网站尝试按通用网页提取。
- **批量归档**：从支持的列表页或知乎问题页收集文章、回答链接，去重后逐篇保存。具体页面类型见[平台注册表](src/platforms/registry.ts)。
- **增量保存**：按来源 URL 跳过已有文章，不覆盖文件。命令返回 JSON，便于脚本获取文件路径、重复项和失败原因。

## 快速开始

需要 **Node.js ≥ 23.6**、npm 和可在沙箱中运行的 Google Chrome（默认）或 Playwright Chromium。Node.js 直接运行 TypeScript 源码，不需要单独构建。以下命令均从 `skills/url2md/` 运行。

> **先检查源码是否完整。** `.gitignore` 中的 `output/` 也匹配 `src/output/`。如果新克隆的目录缺少 `src/output/writer.ts` 等模块，请先向维护者获取完整的 `src/output/` 源码。`npm ci` 只安装依赖，不能补齐这些文件。

```bash
npm ci
test -e config.yaml || cp config.sample.yaml config.yaml
```

打开 `config.yaml`，确认 `output_dir` 指向要保存文章的目录。模板默认写入本目录下的 `output/`。如果不用系统 Chrome，将 `browser_channel` 改为 `chromium`，再运行 `npx playwright-core install chromium`。

```bash
bin/url2md --preflight
bin/url2md 'https://www.ruanyifeng.com/blog/2019/09/getting-started-with-github-actions.html'
```

`PREFLIGHT OK` 表示配置、Node.js 版本、平台规则和浏览器路径通过检查，不代表浏览器已成功启动或目标网站可访问。归档后，按返回 JSON 中的 `files` 路径打开 Markdown。再次运行同一命令时，若文章已存在，可在 `items` 中找到原文件的 `path`。

## 使用示例

```bash
# 一次归档多个链接，临时指定输出目录
bin/url2md --output ./output/inbox \
  'https://zhuanlan.zhihu.com/p/1938293629455152167' \
  'https://x.com/SUOHA_AI/status/2129810628533440681'

# 从少数派列表中最多选取 3 个新候选，基础请求间隔设为 5 秒
bin/url2md 'https://sspai.com/matrix' --limit 3 --delay 5

# 使用指定配置，尝试将图片下载到本地
bin/url2md --config ./config.yaml --download-images \
  'https://www.ruanyifeng.com/blog/2019/09/getting-started-with-github-actions.html'
```

- `--limit N` 接受正整数，分别限制每个列表页或问题页去重后的新候选数，不保证写出 N 篇，也不限制直接传入的单篇链接。
- `--delay SEC` 接受非负数，单位为秒。实际间隔还会叠加 `delay_jitter` 指定范围内的随机延迟。
- 图片默认保留远程链接。`--download-images` 为实验性功能，默认写入输出目录下的 `images/`；`--no-download-images` 可临时关闭配置中启用的下载。两者不能同时使用。
- X 帖子和内嵌长文使用公开的 `/<用户名>/status/<推文 ID>` 链接；独立长文使用 `/<用户名>/article/<文章 ID>` 或 `/i/article/<文章 ID>` 链接。不要把文章 ID 当作推文 ID。

### 配置与路径

默认读取工具目录下的 `config.yaml`，即使传入 `--output` 也需要配置文件。从其他目录调用时，使用 `bin/url2md` 的完整路径。相对路径按以下规则解析：

| 位置 | 相对路径的起点 |
| --- | --- |
| 配置中的 `output_dir`、`cookies_file` | 所用 YAML 文件所在目录 |
| 命令行的 `--config`、`--output` | 执行命令时的工作目录 |

完整配置见 [config.sample.yaml](config.sample.yaml)，默认值及类型约束见 [schema.ts](src/config/schema.ts)。运行 `bin/url2md --help` 查看命令行参数。

只归档有权保存的内容。需要登录时，`cookies_file` 可指向 Playwright Cookie 数组或含 `cookies` 数组的 JSON 文件。将凭证保存在仓库外，不要在命令或日志中暴露令牌。遇到登录墙、验证码、付费墙或 HTTP 403/429 时停止，不绕过访问限制。

## 查看归档结果

归档命令向标准输出写入 JSON。**即使退出码非零，也要检查 `files` 和 `errors`**，批量任务可能已经保存了部分文章。

| `status` | 退出码 | 含义 |
| --- | --- | --- |
| `ok` | 0 | 有新文件，没有任务错误 |
| `duplicate` | 0 | 全部重复，未写入新文件 |
| `partial` | 1 | 有新文件，也有错误 |
| `failed` | 1 或 2 | 未写入新文件；运行失败为 1，参数、配置或预检错误为 2 |

`files` 列出新文件路径，`skipped` 列出重复 URL，`errors` 列出错误。`items` 按 `outcome` 区分 `saved`、`duplicate` 和 `failed`。传入多个链接时，用从 0 开始的 `inputIndex` 对应原始输入。

**任务成功不等于正文完整。** 检查已保存项的 `fidelity`（`full` 或 `partial`）和 `warnings`。例如，`missing_author`、`missing_date` 表示缺少作者或发布日期；仅有 `images_remote` 表示图片仍引用远程地址，不会单独导致 `partial`。

文件名由本地保存日期、清理后的标题和 12 位来源 URL 哈希组成。文件开头的 YAML frontmatter 记录标题、来源、平台、作者、发布日期、保存时间及质量信息。去重只扫描输出目录顶层 `.md` 文件的 `source_url`，不递归扫描子目录。

## 开发与测试

```bash
npm run check       # TypeScript 类型检查，不生成构建产物
npm test            # Node.js 测试；默认跳过真实站点用例
npm run test:live   # 访问真实站点，需要配置、浏览器及网络
```

部分本地集成测试使用临时 HTTP 服务和系统 Chrome。Agent 工作流评测与 npm 测试分开运行，使用方法见 [evals/README.md](evals/README.md)。

```text
bin/url2md          命令行入口
src/cli.ts          参数解析、配置加载和退出码
src/app.ts          批量调度、列表筛选和结果汇总
src/config/         YAML 加载与 Zod 校验
src/browser/        浏览器管理与页面访问检查
src/platforms/      平台识别、选择器和专用提取逻辑
src/extract/        DOM 处理与 Turndown Markdown 转换
src/output/         去重、文件命名、元数据、图片和写入
tests/              自动化测试与 HTML 样本
evals/              Agent 评测用例与本地示例服务
```

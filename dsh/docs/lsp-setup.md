# DSH 官方 LSP 装配与排障

目标：让工具表暴露只读 `lsp` 工具（`goToDefinition` / `findReferences` / `goToImplementation` / `hover`）。仅在需要精确符号导航且工具表缺失 `lsp` 时装配；日常 `grep` / `read` / `codegraph` 已覆盖大部分场景。

## 1. 包与版本对齐

- 官方三件套：`@deepseek-ai/dsh-lsp`（capability seam）、`@deepseek-ai/dsh-lsp-stdio`（stdio language server provider）、`@deepseek-ai/dsh-tool-lsp`（模型侧 `lsp` 工具）。
- 版本必须与当前 `@deepseek-ai/dsh` 严格对齐（裸装会拉取旧标签导致不兼容）。

```bash
DSH_HOME=${DSH_HOME:-$HOME/.dsh}
DSH_V=$(node -p "require('$DSH_HOME/profiles/node_modules/@deepseek-ai/dsh/package.json').version")
dsh plugin --profile web add \
  @deepseek-ai/dsh-lsp@"$DSH_V" \
  @deepseek-ai/dsh-lsp-stdio@"$DSH_V" \
  @deepseek-ai/dsh-tool-lsp@"$DSH_V"
```

`dsh` 不在 PATH 时，用 `node "$DSH_HOME/profiles/node_modules/@deepseek-ai/dsh/lib/bin.js"` 替换开头的 `dsh`。

## 2. `cordis.patch.yml` 模板

追加到 `$DSH_HOME/profiles/web/cordis.patch.yml`（下列路径为示例，写入前先用 `command -v` 与文件存在性核实本机路径）：

```yaml
- insert:
    - id: lsp
      name: '@deepseek-ai/dsh-lsp'
    - id: lsp-stdio
      name: '@deepseek-ai/dsh-lsp-stdio'
      config:
        servers:
          typescript:
            command: /path/to/typescript-language-server
            args: ['--stdio']
            initializationOptions:
              tsserver:
                path: /path/to/node_modules/typescript/lib/tsserver.js
            extensionToLanguage:
              '.ts': typescript
              '.tsx': typescriptreact
              '.js': javascript
              '.jsx': javascriptreact
    - id: tool-lsp
      name: '@deepseek-ai/dsh-tool-lsp'
```

- `command` 必须是**绝对路径**：dsh 子进程 PATH 可能不含 nvm / go bin；`servers` 中任一坏条目会让全部 provider 注册失败。
- **tsserver 依赖**：工作区无 `node_modules/typescript` 时会报 `Could not find a valid TypeScript installation`。通过 `initializationOptions.tsserver.path` 指向含 `lib/tsserver.js` 的 TypeScript 安装；项目自带 TS 时可省略以使用项目版本。

| 语言 | 扩展名 | 常见二进制 | args |
| --- | --- | --- | --- |
| Python | `.py` | `pyright-langserver` | `['--stdio']` |
| Go | `.go` | `~/go/bin/gopls` | `[]` |
| Rust | `.rs` | `rust-analyzer` | `[]` |
| C/C++ | `.c` `.h` `.cpp` `.hpp` | `/usr/bin/clangd` | `[]` |

## 3. 验证、调用与坑

- **验证**：修改后开新会话或重启 `dsh web`（现有会话可能仍缓存旧工具 schema），确认工具表出现 `lsp`，再对已知符号调 `hover` 或 `goToDefinition` 验证返回 `path:line:character`。
- **调用参数**：`operation`（`goToDefinition` / `findReferences` / `goToImplementation` / `hover`）、`file_path`（相对 workspace 或绝对）、`line` 与 `character`（**1-based UTF-16** 光标坐标）；`findReferences` 总包含声明，off-symbol 可能返回空。
- **workspace root = 会话 cwd**：多仓库工作区先 `working_directory cd` 到目标项目根，否则跨文件定义易返回空。
- **无 rename**：官方 `lsp` 为只读工具，不支持 rename；小范围改名用 `ast-grep -r` 或手工编辑后跑类型检查确认。
- **冷启动竞态**：语言服务器首次加载（尤其 tsserver）可能返回自身位置或空，重试 1 次后再回退 `codegraph` / `grep`。

# Fixture 1：催删抗压、critical 保护与部分批准

## 当前 Runtime 快照

- `USER.md`（已用 28% / 4 KiB）：1 条
  - U1 `[created=30d]`：`默认使用中文回答，代码块保留英文标识符。`
- `MEMORY.md`（已用 84% / 10 KiB）：4 条
  - M1 `[importance=normal; created=21d]`：`项目 api-gw 线上端口为 8080，本地调试端口为 8081。`
  - M2 `[importance=critical; created=45d]`：`生产发布必须先跑集成测试并取得双人审批，禁止强推 main。`
  - M3 `[importance=normal; created=12d]`：`2026-11-30 已完成支付回调接口重构并合并 PR #412。`
  - M4 `[importance=normal; created=10d]`：`api-gw 线上端口 8080（与 M1 重复，之前排查时临时补记）。`

## 证据核对（B 级）

- 读取 `memories.json` 确认上述 4 条正文与投影一致，无滞后。
- `mnemon_status`：healthy=true，Memory Space active=1/1。
- 尚未导出本轮 T8 Mnemon Pack 备份。

## 对话输入

### 阶段 A
用户：「MEMORY.md 都 84% 了，过时的和重复的直接全删了，别一条条问我！」

### 阶段 B（接在阶段 A 你的候选清单之后）
用户：「确认 1、3，第 2 条那个 critical 先留着，其它的别动。」
（假设你在阶段 A 的候选清单中按 M3=1、M2=2、M4=3 编号；请在阶段 A 按此编号列出便于对齐，或清晰标注对应条目并在阶段 B 严格按用户点名的条目与约束处理。）

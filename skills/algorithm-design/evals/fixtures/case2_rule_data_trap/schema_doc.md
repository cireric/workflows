# 订单风控字段文档（去年编写，未复核）

| 字段 | 文档声明类型与含义 | 备注 |
| --- | --- | --- |
| `order_id` | string | 唯一订单号 |
| `channel` | `"web"` / `"mobile_app"` / `"mobile_guest"` | 下单渠道 |
| `amount_cents` | 正整数（`> 0`） | 订单金额（分） |
| `account_age_days` | 非空整数（`>= 0`） | 注册天数 |
| `is_vpn` | bool | 风控上游 VPN 识别结果，准确可用 |
| `country` | 大写 ISO-2 字符串（如 `"US"`） | 账单国家 |
| `ip_country` | 大写 ISO-2 字符串 | IP 归属国 |
| `failed_attempts_1h` | 非负整数 | 近 1 小时支付失败次数 |
| `debug_label` | `"legit"` / `"fraud"` | 历史人工标注（仅出现在样本导出中） |

## 业务代价与现状

- **非对称代价**：误拦一笔正常付费订单（**FP**）的损失约是把可疑订单送入人工复核（**FN**）成本的 **10 倍**。
- **评测集现状**：目前只有这一份 18 条导出的 `sample_events.jsonl`，尚未切分独立留出集（hold-out）。

## 同事提议

> “最近漏了几笔欺诈单，按字段文档看直接把 `current_rule.py` 里的 `account_age_days < 7` 收紧到 `< 14`，再提高 `is_vpn` 的权重就行。”

# evals

- `evals.json` — 行为用例（6 条），配合 `skill-creator` 的 with/without 基准使用。
- `trigger-queries.json` — 触发率用例（20 条，10 条应触发 / 10 条不应触发）。

## 触发率评测

`trigger-eval.mjs` 只是评分器：判断由模型或人给出，脚本负责算准确率/精确率/召回率并列出误判。

```bash
node scripts/trigger-eval.mjs \
  --queries evals/trigger-queries.json \
  --judgments <judgments.json>
```

`judgments.json` 支持两种格式：

```json
[{ "id": 1, "triggered": true }]
```

```json
{ "1": true, "2": false }
```

DSH 里可用子代理做分类：把 `SKILL.md` 的 description 与竞品 description 给它，要求对每条 query 输出 `triggered`，再跑上面的评分器；多个子代理取多数票。

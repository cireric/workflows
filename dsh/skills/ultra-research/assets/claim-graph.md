# 主张表模板

每条主张一行，来源 ID 对应报告来源表。表头固定，主张包含竖线时使用 Markdown 转义。

| claim_id | statement | risk | status | sources | counter_search | note |
|---|---|---|---|---|---|---|
| C1 | <核验后的主张原文> | high | supported | [S1][S2] | <实际反证搜索或原文核对> | <证据组与反证裁决> |
| C2 | <证据不足的主张> | normal | partial | [S3] | — | <剩余问题> |
| C3 | <被推翻的主张> | high | refuted | [S4] | <实际反证搜索> | <反证与适用范围> |

风险取 `high`、`normal`、`low`。高风险受支持项使用交叉核验文件的 ID、主张、来源和核对动作。若依据唯一官方原文，在 note 中写适用范围和单源理由。

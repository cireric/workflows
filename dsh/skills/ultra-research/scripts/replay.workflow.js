/**
 * Replay workflow: re-reduce an existing ultra-research run without new collection.
 * Args: { sourceDir, outDir, profile, title, language, requiredQuestions, files, columns }
 */
if (!args || typeof args.sourceDir !== "string" || typeof args.outDir !== "string") {
  throw new Error("replay: sourceDir and outDir are required");
}
const {
  sourceDir,
  outDir,
  profile = "person",
  title = "Replay",
  language = "中文",
  requiredQuestions = [],
  files = ["README.md", "profile.md", "timeline.md", "ideas.md", "quotes.md", "channels.md", "sources.md"],
  columns = [],
} = args;
if (!["report", "person", "table", "reader"].includes(profile)) {
  throw new Error("replay: profile must be report, person, table or reader");
}
if (profile === "table" && (!Array.isArray(columns) || columns.length === 0)) {
  throw new Error("replay: table profile requires columns");
}

const personFiles = files.map(file => `archive/${file}`).join("\n- ");
const profileRules = profile === "person"
  ? `1. ${outDir}/report.md：综合报告，章节：结论 / 生平与角色 / 思想体系 / 作品与演讲 / 言论与出处 / 争议与未决 / 缺口 / 来源 / 方法。
2. 以下档案文件（每份都要有 [S<n>] 来源，不能只写结论）：
- ${personFiles}
- archive/README.md 要列目录、覆盖范围、主要缺口和每个文件用途。
- profile.md 写身份、经历、角色、影响；timeline.md 用「日期 | 事件 | 来源」表；ideas.md 用「观点 | 解释 | 来源」表；quotes.md 用「引文 | 语境/日期 | 来源」表；channels.md 用「平台/渠道 | 链接 | 内容形态 | 备注」表；sources.md 汇总全部来源。`
  : profile === "table"
    ? `1. ${outDir}/report.md：标题 + 2—3 句说明 + 一个 Markdown 表格，列为：${columns.join(" | ")}。表格后写「说明」「矛盾与未决」「缺口」「来源」。每行至少一个 [S<n>] 引用；没有来源的行标「未验证」。`
    : `1. ${outDir}/report.md：综合报告，章节：结论 / 关键发现 / 矛盾与未决 / 缺口与下一步 / 来源 / 方法。每条事实带 [S<n>] 引用。`;

phase("replay");
const text = await agent(`TASK: 基于现有研究交接重做交付物，不重新检索、不新增外部事实。
INPUT:
- 读 ${sourceDir}/waves/ 下所有 *.md（包括此前未登记但存在的文件；逐文件确认可读再用）。
- 读 ${sourceDir}/waves/verified-claims.json。
- 读 ${sourceDir}/scratch/lead-ledger.json 与 ${sourceDir}/run.json。
- 必答问题：${JSON.stringify(requiredQuestions)}。
DELIVERABLE（全部写入 ${outDir}）:
${profileRules}
另外必须写：
- ${outDir}/claim-graph.md：表头 claim_id | statement | risk | status | sources | counter_search | note；risk 只能写 high / normal / low（英文，不要写高/中/低）；status 只能写 supported / partial / refuted / unresolved；高风险 supported 至少两个独立来源组或单源理由。
- 来源格式：archive/sources.md 用「| S1 | 名称 https://… | 级别 | 用途 | 备注 |」表格，或每条「- [S1] https://…」；正文引用用 [S1]。
- ${outDir}/gaps.md：访问限制、失败轴/任务、缺失文件、未核验主张、未闭合线索 ID；注明 replay 使用了哪些此前未登记但存在的 handoff。
- ${outDir}/scratch/lead-ledger.json：源 run 的线索账本原样复制；没有写 []。
- ${outDir}/scratch/key-evidence.json：只收会改变结论的数字/引文；没有写 []。
要求：
- 只用输入文件与其中的来源，不引入新事实；旧说法与 verify 的 corrections 冲突时以 corrections 为准。
- 引文保留原文；数字标口径与单位；每个事实段至少一个引用。
- 中文写作；不要使用 HTML 注释。
- 确认所有文件可读后返回 {ok, notes}。`, { label: "replay-reduce", phase: "replay" });
return { ok: true, report: `${outDir}/report.md`, preview: String(text).slice(0, 300) };

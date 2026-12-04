/** 受控词表：agent 只能从这里选（设计 §9.1）。新增值要先改这张表。 */
export const VOCAB = new Set([
  'ai', 'infra', 'security', 'privacy', 'web', 'languages',
  'hardware', 'science', 'business', 'policy', 'culture', 'other',
])

/**
 * 把 review.json 合并进档案（原地修改 records）。
 *
 * 合并规则（设计 §9）：
 *  - 未知 id：忽略并报告，不新建条目；
 *  - 不在词表内的标签：丢弃并报告，其余标签照常合并；
 *  - tags 去重；
 *  - tag_status = 'tagged' 当且仅当 tags 非空 —— 只写 note 不算打标完。
 *
 * @param {Map<string, object>} records
 * @param {Record<string, { tags?: string[], note?: string }>} review
 * @returns {{ merged: number, unknownIds: string[], rejectedTags: string[] }}
 */
export function mergeReview(records, review) {
  const unknownIds = []
  const rejectedTags = []
  let merged = 0

  for (const [rawId, entry] of Object.entries(review ?? {})) {
    const id = String(rawId)
    const record = records.get(id)
    if (record === undefined) {
      unknownIds.push(id)
      continue
    }

    const tags = []
    for (const tag of Array.isArray(entry?.tags) ? entry.tags : []) {
      const name = String(tag).trim().toLowerCase()
      if (VOCAB.has(name)) {
        if (!tags.includes(name)) tags.push(name)
      } else if (!rejectedTags.includes(name)) {
        rejectedTags.push(name)
      }
    }

    record.tags = tags
    if (typeof entry?.note === 'string') record.note = entry.note
    record.tag_status = tags.length > 0 ? 'tagged' : 'pending'
    merged += 1
  }

  return { merged, unknownIds, rejectedTags }
}

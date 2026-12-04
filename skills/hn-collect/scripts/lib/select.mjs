import { scoreStory } from './score.mjs'

const LATE_MIN_AGE_HOURS = 24
const LATE_MIN_POINTS = 300

function ageHoursOf(hit, nowMs) {
  return Math.max((nowMs / 1000 - Number(hit.created_at_i ?? 0)) / 3600, 0.25)
}

/**
 * 从候选中挑本轮新入库条目。
 *
 * 名额规则（定稿 §7.2.4）：
 *  1. 先按 score 降序排；
 *  2. 从中挑出满足「age >= 24h 且 points >= 300」的迟到爆款，最多 lateReserve 条，
 *     它们优先占名额（这些帖的 gravity 已经被时间压得很低，不保留就永远进不来）；
 *  3. 剩余名额按 score 顺序补足。
 * 两条轨道不会重复选中同一个 id —— 第 2 步挑中的会从第 3 步的列表里排除。
 *
 * @param {{ candidates: object[], existing: Map<string, object>, top: number,
 *           lateReserve: number, nowMs: number }} input
 * @returns {{ picked: object[], latePicked: object[], skipped: number }}
 */
export function selectNew({ candidates, existing, top, lateReserve, nowMs }) {
  const scored = (candidates ?? [])
    .filter((hit) => !existing.has(String(hit.objectID)))
    .map((hit) => ({ ...hit, __score: scoreStory(hit, nowMs).score }))
    .sort((a, b) => b.__score - a.__score)

  const limit = Math.max(0, Number(top) || 0)
  const reserve = Math.min(Math.max(0, Number(lateReserve) || 0), limit)

  const late = scored
    .filter((hit) => ageHoursOf(hit, nowMs) >= LATE_MIN_AGE_HOURS && Number(hit.points ?? 0) >= LATE_MIN_POINTS)
    .sort((a, b) => Number(b.points ?? 0) - Number(a.points ?? 0))
    .slice(0, reserve)

  const lateIds = new Set(late.map((hit) => String(hit.objectID)))
  const rest = scored.filter((hit) => !lateIds.has(String(hit.objectID))).slice(0, limit - late.length)

  const picked = [...late, ...rest].sort((a, b) => b.__score - a.__score)
  return { picked, latePicked: late, skipped: Math.max(0, scored.length - picked.length) }
}

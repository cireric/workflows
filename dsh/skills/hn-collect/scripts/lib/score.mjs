// 评分：HN 的 gravity 排序 + 讨论热度微调。
// 为什么不用 v1 的 points/age：48h 窗口里它天然奖励「已经攒了很久分」的帖，
// 实测 top20 里 6 小时内的新帖是 0 条。gravity 会随时间衰减，年轻帖才排得上来。

const GRAVITY_EXPONENT = 1.8
const MIN_AGE_HOURS = 0.25 // 15 分钟下限：防止「刚发布 1 分钟」把分数放大到无穷
const DISCUSSION_WEIGHT = 0.3

/**
 * @param {{ points?: number, num_comments?: number, created_at_i?: number }} hit
 * @param {number} nowMs 毫秒时间戳
 * @returns {{ gravity: number, discussion_rate: number, score: number }}
 */
export function scoreStory(hit, nowMs) {
  const points = Number(hit?.points ?? 0)
  const comments = Number(hit?.num_comments ?? 0)
  const createdAt = Number(hit?.created_at_i ?? 0)
  const nowSec = nowMs / 1000
  const ageHours = Math.max((nowSec - createdAt) / 3600, MIN_AGE_HOURS)

  const gravity = (points - 1) / (ageHours + 2) ** GRAVITY_EXPONENT
  const discussion_rate = comments / ageHours
  const score = gravity + DISCUSSION_WEIGHT * discussion_rate
  return { gravity, discussion_rate, score }
}

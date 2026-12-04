/**
 * 榜单条数健全性检查：页面改版时条数会突变，这里让它显式失败，
 * 而不是悄悄少收一半数据污染后面的环比。
 */
export function assertPageSize(count, previousCounts = [], { min = 10, maxDrift = 0.3 } = {}) {
  if (count < min) throw new Error(`只解析出 ${count} 条（<${min}），疑似页面结构变化`);
  const prev = previousCounts.filter(Number.isFinite).at(-1);
  if (!prev) return;
  const drift = Math.abs(count - prev) / prev;
  if (drift > maxDrift) {
    throw new Error(`条数从 ${prev} 变成 ${count}（波动 ${Math.round(drift * 100)}%），疑似页面结构变化`);
  }
}

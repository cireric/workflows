// URL 归一化：只求「稳定」，不求完美（不跟随跳转、不解析短链）。
// 关键取舍：只剥追踪参数，保留其余查询串。
// 因为 watch?v=xxx / index.php?id=123 这类 URL 的查询串就是身份，
// 剥掉它们会把不同文章归成一个 key，duplicate_of 会大面积误判。

const TRACKING_EXACT = new Set([
  'ref', 'ref_src', 'source', 'fbclid', 'gclid',
  'mc_cid', 'mc_eid', '_hsenc', '_hsmsm',
])

function isTracking(param) {
  const name = param.split('=')[0].toLowerCase()
  return name.startsWith('utm_') || TRACKING_EXACT.has(name)
}

/**
 * @param {string|undefined|null} url
 * @param {string|number} id
 * @returns {string}
 */
export function urlKey(url, id) {
  const raw = typeof url === 'string' ? url.trim() : ''
  if (raw === '') return 'hn:' + id

  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    return raw.replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '').toLowerCase()
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
  const params = parsed.search
    .replace(/^\?/, '')
    .split('&')
    .filter(Boolean)
    .filter((p) => !isTracking(p))

  const path = parsed.pathname.replace(/\/+$/, '')
  const query = params.length > 0 ? '?' + params.join('&') : ''
  return host + path + query
}

const TRACKING_PARAM =
  /^(?:utm_[a-z0-9_]*|spm[a-z0-9_]*|fbclid|gclid|dclid|yclid|msclkid|twclid|ttclid|igshid|mc_cid|mc_eid|mkt_tok|_hsenc|_hsmi|ref_src|ref_url|isappinstalled|vero_id|oly_(?:anon|enc)_id)$/i

const SECRET_PARAM =
  /(?:token|secret|password|passwd|pwd|signature|sig|ticket|session_?id)$|^(?:access|private|api|secret)[-_]?key$|^auth[-_]?code$/i

const X_HOST = /(?:^|\.)(?:x|twitter)\.com$/i

/**
 * Identity survives, attribution and credentials do not.
 * A whitelist would collapse query-addressed articles (WeChat's
 * `?__biz=&mid=&idx=&sn=`) into one dedupe key and a dead `source_url`.
 */
function dropsParam(key: string, host: string): boolean {
  if (TRACKING_PARAM.test(key)) return true
  if (host === 'mp.weixin.qq.com' && /^(?:from|share_source|share_token)$/i.test(key)) return true
  return X_HOST.test(host) && /^(?:s|t)$/i.test(key)
}

function cleanUrlObject(raw: string): URL {
  const url = new URL(raw.trim())
  removeSecrets(url)
  if (!/^#!?\//.test(url.hash)) url.hash = ''
  const host = url.hostname
  const params = [...url.searchParams.entries()]
    .filter(([key]) => !dropsParam(key, host))
    .sort(([a], [b]) => a.localeCompare(b))
  url.search = ''
  for (const [key, value] of params) url.searchParams.append(key, value)
  return url
}

/** Keep functional query parameters and ordinary anchors on links in the article. */
export function cleanContentUrl(raw: string): string {
  const fragment = raw.startsWith('#')
  if (!fragment && !isHttpUrl(raw)) return raw
  const url = new URL(raw, 'https://example.invalid')
  if (!removeSecrets(url)) return raw
  return fragment ? '' : url.toString()
}

function removeSecrets(url: URL): boolean {
  const keys = [...url.searchParams].filter(([key, value]) => SECRET_PARAM.test(key) || containsSecret(value))
  const sensitiveHash = containsSecret(url.hash.slice(1))
  if (!keys.length && !url.username && !url.password && !sensitiveHash) return false
  url.username = ''
  url.password = ''
  for (const [key] of keys) url.searchParams.delete(key)
  if (sensitiveHash) url.hash = ''
  return true
}

function containsSecret(input: string): boolean {
  if (!input) return false
  let value = input
  for (let depth = 0; depth < 3; depth++) {
    if (/https?:\/\/[^/?#\s]+@/i.test(value)) return true
    for (const field of value.split(/[?&#]/)) {
      const eq = field.indexOf('=')
      if (eq > 0 && SECRET_PARAM.test(field.slice(0, eq))) return true
    }
    if (!value.includes('%')) break
    try { value = decodeURIComponent(value) } catch { break }
  }
  return false
}

/** URL for frontmatter: preserves the original host (including www). */
export function cleanUrl(raw: string): string {
  return cleanUrlObject(raw).toString()
}

/** Canonical dedupe key: additionally removes www. */
export function normalizeUrl(raw: string): string {
  const url = cleanUrlObject(raw)
  url.hostname = url.hostname.replace(/^www\./, '')
  return url.toString()
}

export function redactUrl(raw: string): string {
  try {
    const url = new URL(raw.trim())
    url.username = ''
    url.password = ''
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    return '[invalid-url]'
  }
}

export function isHttpUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function redactTextUrls(text: string): string {
  return text.replace(/https?:\/\/[^\s"'<>]+/gi, redactUrl)
}

export const CONTENT_URL = /https?:\/\/[^\s"'<>，。！？、；）`]+/gi

export function cleanContentText(text: string): string {
  return text.replace(CONTENT_URL, (raw) => {
    const trailing = /[),.;!?]+$/.exec(raw)?.[0] ?? ''
    const url = trailing ? raw.slice(0, -trailing.length) : raw
    return `${cleanContentUrl(url)}${trailing}`
  })
}

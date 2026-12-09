const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function trendingUrl({ since = 'daily', language = '' } = {}) {
  const url = new URL('https://github.com/trending');
  if (since && since !== 'all') url.searchParams.set('since', since);
  if (language) url.searchParams.set('language', language);
  return url.toString();
}

/**
 * 抓 trending 页面。3 次指数退避（2s/6s/18s），只接受「200 且体积像页面」的响应。
 * GitHub 对高频匿名请求会挂起连接，超时是常态，不是异常。
 */
export async function fetchTrendingHtml({
  since = 'daily',
  language = '',
  retries = 3,
  timeoutMs = 25000,
  fetchImpl = fetch,
  sleepImpl = sleep,
} = {}) {
  const url = trendingUrl({ since, language });
  let lastErr;
  for (let i = 0; i < retries; i++) {
    const t0 = Date.now();
    try {
      const res = await fetchImpl(url, {
        headers: {
          'user-agent': UA,
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const html = await res.text();
      if (res.status === 200 && html.length > 50000) {
        return { url, html, ms: Date.now() - t0, attempts: i + 1 };
      }
      lastErr = new Error(`http ${res.status}, ${html.length} bytes`);
    } catch (e) {
      lastErr = e;
    }
    if (i < retries - 1) await sleepImpl(2000 * 3 ** i);
  }
  throw new Error(`fetch failed after ${retries} attempts: ${lastErr?.message}`);
}

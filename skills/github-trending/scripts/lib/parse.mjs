const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(s = '') {
  return String(s).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, ent) => {
    if (ent[0] === '#') {
      const code = ent[1].toLowerCase() === 'x' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[ent] ?? m;
  });
}

const stripTags = (s = '') => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const toNum = (s) => {
  if (s == null) return null;
  const n = Number(String(s).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

export const HEAT_LABEL = {
  daily: 'stars today',
  weekly: 'stars this week',
  monthly: 'stars this month',
};

/**
 * 页面上一个榜单条目都没有。
 *
 * 两种可能：该榜此刻确实为空（页面事实），或页面改版/被抓取降级（技能缺陷）。
 * 页面自己给了判据：空榜会渲染一句空状态文案。有文案 → 可确认是空榜；
 * 没有文案却有 0 条目 → 才是真的可疑。调用方据此决定要不要请人核对。
 */
export class EmptyTrendingPage extends Error {
  constructor({ blocks = 0, confirmed = false } = {}) {
    super(
      confirmed
        ? 'parseTrending: 页面没有任何榜单条目（含空状态文案，可确认该榜此刻为空）'
        : 'parseTrending: 页面没有 <article class="Box-row"> 条目，也没有空状态文案 — 疑似页面改版',
    );
    this.name = 'EmptyTrendingPage';
    this.code = 'EMPTY_TRENDING_PAGE';
    this.blocks = blocks;
    this.confirmed = confirmed;
  }
}

/** 空榜时空状态文案；实测 0 条目必有、有条目必无。 */
export const EMPTY_STATE_RE = /don[’']t have any trending repositories/i;

/** 页面上有 N 个条目，但解析器只认出 M 个（M<N）：解析器漏读，属页面改版。 */
export class PartialParse extends Error {
  constructor(blocks, parsed) {
    super(`parseTrending: 页面 ${blocks} 条，只解析出 ${parsed} 条 — 解析器漏读，疑似页面结构变化`);
    this.name = 'PartialParse';
    this.code = 'PARTIAL_PARSE';
    this.blocks = blocks;
    this.parsed = parsed;
  }
}

/**
 * 解析 github.com/trending 的服务端渲染页面。
 * 条数由页面决定：同一时刻全局榜 11 条、javascript 榜 6 条、typescript 榜 17 条都出现过，
 * 所以既不写死 25，也不设下限——只要求解析结果与页面上的条目数一一对齐。
 */
export function parseTrending(html, { since = 'daily' } = {}) {
  if (!html || typeof html !== 'string') throw new Error('parseTrending: empty html');
  const chunks = html.split(/<article class="Box-row/g).slice(1);
  const label = HEAT_LABEL[since] ?? HEAT_LABEL.daily;
  const repos = [];

  for (const chunk of chunks) {
    const art = chunk.split('</article>')[0];
    const h2 = art.match(/<h2[\s\S]{0,4000}?<\/h2>/);
    if (!h2) continue;
    const href = h2[0].match(/href="\/([^"/?#]+\/[^"/?#]+)"/);
    if (!href) continue;
    const repo = decodeEntities(href[1]).trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) continue;

    const desc = art.match(/<p class="col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const lang = art.match(/itemprop="programmingLanguage">([^<]+)</);
    const stars = art.match(/href="[^"]*\/stargazers"[^>]*>([\s\S]*?)<\/a>/);
    const forks = art.match(/href="[^"]*\/forks"[^>]*>([\s\S]*?)<\/a>/);
    const heatRe = new RegExp(`([\\d,]+)\\s+${label}`);
    const heat = art.match(heatRe);

    repos.push({
      rank: repos.length + 1,
      repo,
      url: `https://github.com/${repo}`,
      description: desc ? decodeEntities(stripTags(desc[1])) : '',
      language: lang ? decodeEntities(lang[1]).trim() : null,
      stars_total: toNum(stars ? stripTags(stars[1]).replace(/\s/g, '') : null),
      forks: toNum(forks ? stripTags(forks[1]).replace(/\s/g, '') : null),
      heat: toNum(heat?.[1]),
      heat_label: label,
    });
  }

  // 条数不是结构信号：页面给几条就存几条。真正的结构变化表现为「页面上有 N 个条目，
  // 解析器只认出 M 个（M<N）」，那才是漏读；用对齐检查抓它，而不是拿条数跟历史比。
  const blocks = chunks.length;
  if (blocks === 0) throw new EmptyTrendingPage({ blocks, confirmed: EMPTY_STATE_RE.test(html) });
  if (repos.length !== blocks) throw new PartialParse(blocks, repos.length);
  return repos;
}

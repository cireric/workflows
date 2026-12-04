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
 * 解析 github.com/trending 的服务端渲染页面。
 * 页面每档返回的条数会变（2026-12 实测 16 条），不写死 25。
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

  if (repos.length < 5) throw new Error(`parseTrending: only ${repos.length} rows parsed — page structure likely changed`);
  return repos;
}

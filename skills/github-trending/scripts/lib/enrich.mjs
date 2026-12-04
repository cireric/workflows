const FIELDS = `
  stargazers { totalCount }
  forks { totalCount }
  createdAt
  primaryLanguage { name }
  licenseInfo { spdxId }
  issues(states: OPEN) { totalCount }
  repositoryTopics(first: 20) { nodes { topic { name } } }
  owner { __typename }
`;

const API = 'https://api.github.com/graphql';

/**
 * 一次 GraphQL 调用补全一批仓库（比逐仓库 REST 少 15 倍请求）。
 * token 由 collect.sh 从 `gh auth token` 注入；没有 token 时整批标错，不阻塞采集。
 * 本沙箱里 node 不能 spawn 子进程，所以这里只用 fetch。
 */
export async function enrichRepos(repos, { token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN, timeoutMs = 30000 } = {}) {
  const map = new Map();
  if (!repos.length) return map;
  if (!token) {
    for (const r of repos) map.set(r, { error: 'GH_TOKEN missing (run via collect.sh)' });
    return map;
  }

  const parts = repos.map((r, i) => {
    const [owner, name] = r.split('/');
    return `r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${FIELDS} }`;
  });

  let json;
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: {
          authorization: `bearer ${token}`,
          'content-type': 'application/json',
          'user-agent': 'dsh-github-trending-skill',
        },
        body: JSON.stringify({ query: `query { ${parts.join(' ')} }` }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 401 || res.status === 403) {
        const body = await res.text();
        throw Object.assign(new Error(`http ${res.status}: ${body.slice(0, 120)}`), { fatal: true });
      }
      json = await res.json();
      if (res.status !== 200) throw new Error(`http ${res.status}: ${JSON.stringify(json).slice(0, 120)}`);
      break;
    } catch (e) {
      lastErr = e;
      if (e.fatal || attempt === 3) break;
      await new Promise((r) => setTimeout(r, 2000 * 3 ** (attempt - 1)));
    }
  }
  if (!json) {
    for (const r of repos) map.set(r, { error: `graphql: ${String(lastErr?.message).slice(0, 140)}` });
    return map;
  }

  const data = json?.data ?? {};
  repos.forEach((repo, i) => {
    const d = data[`r${i}`];
    if (!d) {
      map.set(repo, { error: 'not found or private' });
      return;
    }
    map.set(repo, {
      stars_total: d.stargazers?.totalCount ?? null,
      forks: d.forks?.totalCount ?? null,
      created_at: d.createdAt ? d.createdAt.slice(0, 10) : null,
      topics: (d.repositoryTopics?.nodes ?? []).map((n) => n.topic.name),
      license: d.licenseInfo?.spdxId ?? null,
      open_issues: d.issues?.totalCount ?? null,
      owner_type: d.owner?.__typename ?? null,
      language_api: d.primaryLanguage?.name ?? null,
    });
  });
  return map;
}

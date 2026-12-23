# Platform-Specific Signals

Consult this file only when evaluating content from specific CN or EN/global
platforms. Each row lists **non-obvious, observable structural signals** tied
to platform mechanics and concrete verification actions.

## Chinese platforms

| Platform | Observable structural signal | Concrete check |
| --- | --- | --- |
| 知乎 (Zhihu) | Technical answers end with product plugs or repeated brand mentions by the same high-follower account | Check author history for brand collaboration patterns; compare against non-KOL answers on the same thread |
| 小红书 (Xiaohongshu) | Uniformly styled posts plus "求链接" comment clusters or folded purchase links | Search explicitly for negative/complaint notes on the same SKU and unfiltered user photos |
| B站 (Bilibili) | Collapsed "合作/赞助" note in description or brand-aligned conclusion with missing drawbacks | Read expanded description and top critical comments; cross-check unsponsored teardowns or reviews |
| 抖音 (Douyin) | Short-form assertions with no displayed data source, live-commerce countdown urgency, and homogenous comments | Request or extract transcript to inspect logic; search independent discussions on accessible text platforms (知乎/微博/B站) |
| 微信 (WeChat) | Moments/group posts unindexed externally; Official Account articles carry the sharer's interpersonal trust | Separate who shared it from source quality; verify Moments/group claims via searchable primary/independent sources |
| 微博 (Weibo) | Near-identical structure/wording rewrites across marketing accounts; clustered timestamps and newly created commenters under trending topics | Trace earliest original post; compare comment timestamp spread and off-trending discussion quality |
| 豆瓣 (Douban) | C/U-shaped rating distribution, gap >1.0 vs. mass ticketing platforms (猫眼/淘票票), <10k votes with extreme highs, or sharp first-week swings | Inspect vote distribution shape and count; wait 2–4 weeks post-release for fan-driven titles; read high-vote long reviews alongside mass ratings |

## English & global platforms

| Platform | Observable structural signal | Concrete check |
| --- | --- | --- |
| Reddit | Top Google rank creates "internet consensus" illusion from one niche subreddit; unusual karma-to-age ratio or single-brand posting history | Compare multiple subreddits; inspect account history for astroturfing; note demographic skew (young, English, tech-heavy) |
| X (Twitter) | Paid verification badge boosted by feed algorithm; revenue-share incentives reward polarization; Community Notes absent on split topics | Treat blue check as paid status, not authority; compare unverified domain replies; check wire/fact-check sources on disputed claims |
| YouTube | Collapsed "Show more" disclosure, "partnered with" wording instead of `#ad`, high-frequency template uploads (>5/day), or >2-year-old videos still ranking in fast-moving topics | Check first 30s and expanded description for disclosure; audit channel upload diversity; verify publication date against current versions; use search over recommendations |
| Amazon & e-commerce | "Vine Voice" review tags, review bursts, merged variants mixing distinct models or older hardware revisions under one star rating | Filter to non-Vine mid/low ratings by date and exact purchased variant; verify SKU/revision matches the product under review |
| Medium | Paywall-driven headlines, author links to own SaaS/course, hidden affiliate links, or templated AI summaries with no verifiable background | Inspect author's prior posts and external credentials; cross-check claims outside Medium |

## Adding new signals

Add a row only after a **real missed failure** in practice. Keep signals
observable (text/structure/timing cues, not subjective vibes) and checks
tool-agnostic and actionable (if a platform is gated or unindexed, specify the
indirect cross-platform check).

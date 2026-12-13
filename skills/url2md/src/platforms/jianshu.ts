import { definePlatform } from './define.ts'
import { configAdapter } from './generic.ts'

export const jianshu = definePlatform(configAdapter, {
  name: '简书',
  article_patterns: ['jianshu\\.com/p/'],
  list_patterns: ['jianshu\\.com/u/'],
  article_selector: 'article, .article, ._2gDJMmCVA5UvC-cfDwZzJw',
  title_selector: 'h1, .title, ._2zeTMsM5q05HTvYg3D5KVC',
  author_selector: '.author .name, .nickname, ._23I9m-aPK-9hXkE8bPTh7V',
  date_selector: ".publish-time, .time, [data-testid='public-time']",
  list_link_selector: "a[href*='/p/']",
  needs_scroll: true,
  wait_selector: 'article, .article',
  tail_noise_markers: [
    '相关推荐',
    '猜你喜欢',
    '为你推荐',
    '热门推荐',
    '广告',
    '推广',
    '赞助',
    '扫码关注',
    '长按关注',
    '阅读原文',
    '点击阅读原文',
    '转载请联系',
  ],
})

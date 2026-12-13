import { definePlatform } from './define.ts'
import { configAdapter } from './generic.ts'

export const bilibili = definePlatform(configAdapter, {
  name: 'Bilibili专栏',
  article_patterns: ['bilibili\\.com/read/cv'],
  list_patterns: ['space\\.bilibili\\.com/.*/article'],
  article_selector: '.article-content, .read-article-box, #read-article-holder',
  title_selector: 'h1.title, .article-title, h1',
  author_selector: '.author-name, .up-name, .name',
  date_selector: '.publish-time, .time, .pubdate',
  list_link_selector: "a[href*='/read/cv']",
  needs_scroll: true,
  wait_selector: '.article-content',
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
    '关注公众号',
    '阅读原文',
    '点击阅读原文',
    '转载请联系',
  ],
})

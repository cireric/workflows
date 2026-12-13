import { definePlatform } from './define.ts'
import { configAdapter } from './generic.ts'

export const sspai = definePlatform(configAdapter, {
  name: '少数派',
  article_patterns: ['sspai\\.com/post/'],
  list_patterns: ['sspai\\.com/user/.*/posts', 'sspai\\.com/matrix'],
  article_selector: '.wangEditor-txt, .article-body',
  title_selector: 'h1.article__header__title, h1.article-title, h1',
  author_selector: '.ss__user__card__nickname__wrapper, .article__header__author',
  date_selector: '.article__header__date',
  list_link_selector: "a[href*='/post/']",
  wait_selector: '.wangEditor-txt, .article-body',
  tail_noise_markers: [
    '相关推荐',
    '猜你喜欢',
    '为你推荐',
    '热门推荐',
    '广告',
    '推广',
    '赞助',
    '商务合作',
    '扫码关注',
    '长按关注',
    '阅读原文',
    '点击阅读原文',
    '转载请联系',
  ],
})

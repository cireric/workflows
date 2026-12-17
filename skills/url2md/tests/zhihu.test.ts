import test from 'node:test'
import assert from 'node:assert/strict'
import { filterAnswerUrls, mergeAnswerUrls, questionId } from '../src/platforms/zhihu.ts'

test('extracts and filters Zhihu answer URLs by question id', () => {
  assert.equal(questionId('https://www.zhihu.com/question/440957405?sort=vote_count'), '440957405')
  const urls = [
    'https://www.zhihu.com/question/440957405/answer/2635902729',
    'https://www.zhihu.com/question/440957405/answer/2635902729?utm=x',
    'https://www.zhihu.com/question/20357247/answer/1741054270',
    'https://zhuanlan.zhihu.com/p/123',
  ]
  assert.deepEqual(filterAnswerUrls(urls, '440957405'), [
    'https://www.zhihu.com/question/440957405/answer/2635902729',
  ])
})

test('merges DOM and initial-data answer URLs without duplicates', () => {
  assert.deepEqual(
    mergeAnswerUrls(
      ['https://www.zhihu.com/question/1/answer/2', 'https://www.zhihu.com/question/1/answer/3'],
      ['https://www.zhihu.com/question/1/answer/3', 'https://www.zhihu.com/question/1/answer/4'],
    ),
    [
      'https://www.zhihu.com/question/1/answer/2',
      'https://www.zhihu.com/question/1/answer/3',
      'https://www.zhihu.com/question/1/answer/4',
    ],
  )
})

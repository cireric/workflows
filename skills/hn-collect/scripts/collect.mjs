#!/usr/bin/env node
// HN 热帖收集：取数 → 评分 → 筛选 → 去重合并 → 原子落盘。
// 设计文档：docs/inbox/2026-10-22-hn-collect-design-v2.md
//
// 用法：
//   node collect.mjs --out <dir> [--now ISO] [--top 20] [--min-gravity 0.2]
//                    [--window 48h] [--late-reserve 4] [--fresh-window 6h]
//                    [--min-gravity 0.2] [--fixture <dir>] [--max-pages N]
//                    [--skip-gap-check]

import { readFile, writeFile, unlink, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { scoreStory } from './lib/score.mjs'
import { selectNew } from './lib/select.mjs'
import { urlKey } from './lib/urlkey.mjs'
import { readArchive, writeArchiveAtomic } from './lib/archive.mjs'
import { mergeReview } from './lib/review.mjs'
import { readState, writeState, acquireLock, releaseLock, touchLock } from './lib/state.mjs'
import { runRender } from './render.mjs'

const HOUR = 3600
const ALGOLIA = 'https://hn.algolia.com/api/v1/search_by_date'
const ALGOLIA_MAX_HITS = 1000

// ── 参数解析 ────────────────────────────────────────────────────────────────

const HELP_TEXT = `用法：node collect.mjs --out <档案目录> [选项]

  --out <dir>          档案目录（默认 docs/hackernews）
  --top <n>            每轮新入库名额上限（默认 20；0 = 只打标不新增）
  --merge-only         只合并 review.json 并重渲染，不联网、不写 .state.json
  --min-gravity <n>    噪音地板，原值尺度（默认 0.2 ≈ 8 小时 14 分）
  --window <48h|7d>    主窗口（默认 48h）
  --fresh-window <6h>  额外补抓的「最新」窗口（默认 6h；0 = 关闭）
  --fresh-pts <n>      新鲜窗口的 points 下限（默认 0）
  --late-reserve <n>   给「24h 以上且 300 分以上」的迟到爆款保留几个名额（默认 4）
  --min-interval <6h>  距上次成功运行不足该值时只更新不新增（默认 6h；0 = 关闭）
  --max-pages <n>      人为限制翻页数（设置了就会告警丢弃条数）
  --now <ISO>          注入当前时间（测试/补档用）
  --fixture <dir>      用本地冻结响应代替网络（测试用）
  --skip-gap-check     跳过漏档告警
  --no-render          不重新生成 index.html（默认每轮结束都生成）
  --help               打印本说明`;



function parseWindow(value) {
  const trimmed = String(value).trim()
  if (trimmed === '0') return 0
  const m = /^(\d+(?:\.\d+)?)\s*([hd])$/i.exec(trimmed)
  if (!m) throw new Error('无法解析窗口: ' + value)
  return Number(m[1]) * (m[2].toLowerCase() === 'd' ? 24 : 1)
}

export function parseArgs(argv) {
  const out = {
    out: 'docs/hackernews', now: null, top: 20, minGravity: 0.2,
    window: 48, lateReserve: 4, freshWindow: 6, freshPts: 0,
    minInterval: 6, fixture: null, maxPages: null, skipGapCheck: false, render: true, mergeOnly: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(a + ' 缺少取值')
      return v
    }
    switch (a) {
      case '--out': out.out = next(); break
      case '--merge-only': out.mergeOnly = true; break
      case '--now': out.now = next(); break
      case '--top': out.top = Number(next()); break
      case '--min-gravity': out.minGravity = Number(next()); break
      case '--window': out.window = parseWindow(next()); break
      case '--late-reserve': out.lateReserve = Number(next()); break
      case '--fresh-window': out.freshWindow = parseWindow(next()); break
      case '--fresh-pts': out.freshPts = Number(next()); break
      case '--min-interval': out.minInterval = parseWindow(next()); break
      case '--fixture': out.fixture = next(); break
      case '--max-pages': out.maxPages = Number(next()); break
      case '--skip-gap-check': out.skipGapCheck = true; break
      case '--no-render': out.render = false; break
      case '--help': out.help = true; break
      default: throw new Error('未知参数: ' + a)
    }
  }
  return out
}

// ── 取数 ────────────────────────────────────────────────────────────────────

/**
 * Algolia 的 numericFilters。必须同时有上下界：只给下界时，指定过去的 --now 会把
 * “从那时到现在”的最新 1000 条全取回来，目标区间反而被挤掉，分段补档会静默失效。
 */
export function buildNumericFilters(nowSec, windowHours, minPoints) {
  const since = nowSec - windowHours * HOUR
  return 'created_at_i>' + since + ',created_at_i<' + nowSec + ',points>' + minPoints
}

async function fetchPage({ fixture, nowSec, windowHours, minPoints, page }) {
  if (fixture) {
    // 测试路径：fixture 目录里每页一个 page<N>.json；缺文件等价于该页请求失败
    const file = join(fixture, 'page' + page + '.json')
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch {
      throw new Error('fixture 缺页：' + file + '（模拟第 ' + page + ' 页请求失败）')
    }
    return JSON.parse(text)
  }

  const params = new URLSearchParams({
    tags: 'story',
    numericFilters: buildNumericFilters(nowSec, windowHours, minPoints),
    hitsPerPage: '200',
    page: String(page),
  })
  const res = await fetch(ALGOLIA + '?' + params.toString())
  if (!res.ok) throw new Error('Algolia HTTP ' + res.status + '（page ' + page + '）')
  return await res.json()
}

/**
 * 翻页取全。任一页失败即抛错——调用方必须整次作废，不能留下半截数据。
 * @returns {Promise<{ hits: object[], nbHits: number, nbPages: number, truncated: object|null }>}
 */
/**
 * 客户端再过滤一遍窗口与分数下限。
 * 线上 Algolia 已经在服务端过滤过，这里是幂等的；
 * fixture 模式下它是唯一的过滤来源，所以测试才能真正覆盖窗口语义。
 */
function applyWindowFilter(hits, nowSec, windowHours, minPoints) {
  const since = nowSec - windowHours * HOUR
  return hits.filter((hit) => {
    const createdAt = Number(hit.created_at_i ?? 0)
    return Number.isFinite(createdAt) && createdAt >= since && Number(hit.points ?? 0) > minPoints
  })
}

async function fetchAll({ fixture, nowSec, windowHours, minPoints, maxPages, stderr }) {
  const hits = []
  let first = null
  let page = 0
  let truncated = null

  for (;;) {
    const data = await fetchPage({ fixture, nowSec, windowHours, minPoints, page })
    if (first === null) first = data
    hits.push(...(data.hits ?? []))

    const nbPages = Number(data.nbPages ?? 1)
    const reachedLimit = maxPages !== null && page + 1 >= maxPages
    if (reachedLimit && page < nbPages - 1) {
      truncated = { nbHits: Number(data.nbHits ?? 0), fetched: hits.length, nbPages }
      const dropped = Math.max(0, Number(data.nbHits ?? 0) - hits.length)
      stderr('[warn] --max-pages ' + maxPages + ' 人为截断：窗口共 ' + data.nbHits + ' 条，只取 ' + hits.length +
        ' 条，丢弃的是最老的 ' + dropped + ' 条')
      break
    }
    if (page >= nbPages - 1) break
    page += 1
    if (page > 50) break // 防御：API 异常时不死循环
  }

  if (!truncated && first && Number(first.nbHits ?? 0) > ALGOLIA_MAX_HITS) {
    const dropped = Number(first.nbHits) - Math.min(hits.length, ALGOLIA_MAX_HITS)
    stderr('[warn] Algolia 单查询上限 ' + ALGOLIA_MAX_HITS + ' 条：窗口共 ' + first.nbHits + ' 条，只能取到 ' +
      hits.length + ' 条，丢弃最老 ' + dropped + ' 条')
  }

  return {
    hits: applyWindowFilter(hits, nowSec, windowHours, minPoints),
    rawCount: hits.length,
    nbHits: Number(first?.nbHits ?? 0),
    nbPages: Number(first?.nbPages ?? 1),
    truncated,
  }
}

// ── 主流程 ─────────────────────────────────────────────────────────────────

/**
 * 供 CLI 与测试共用。测试传 fixture 与固定 now，完全不碰网络。
 * @returns {Promise<{ exitCode: number, summary: object, stats: object }>}
 */
export async function runCollect(opts) {
  const {
    out, now, fixture, top, minGravity,
    lateReserve, freshPts, maxPages, skipGapCheck, render = true, mergeOnly = false,
    stdout = (s) => process.stdout.write(s + '\n'),
    stderr = (s) => process.stderr.write(s + '\n'),
  } = opts

  const nowMs = now === null || now === undefined ? Date.now() : Date.parse(now)
  if (!Number.isFinite(nowMs)) {
    stderr('[error] --now 无法解析：' + now)
    return { exitCode: 1, summary: {}, stats: {} }
  }
  const windowHours = typeof opts.window === 'string' ? parseWindow(opts.window) : Number(opts.window)
  const freshWindow = typeof opts.freshWindow === 'string' ? parseWindow(opts.freshWindow) : Number(opts.freshWindow)
  const minInterval = opts.minInterval === undefined ? 6
    : (typeof opts.minInterval === 'string' ? parseWindow(opts.minInterval) : Number(opts.minInterval))
  const nowSec = Math.floor(nowMs / 1000)
  const summary = { added: 0, updated: 0, skipped: 0, pending: 0, overThreshold: 0, maxSkippedScore: null }

  const archivePath = join(out, 'archive.jsonl')
  const statePath = join(out, '.state.json')
  const reviewPath = join(out, 'review.json')
  const newPath = join(out, 'new.json')

  await mkdir(out, { recursive: true })

  // 锁的时效必须用真实时钟：--now 是可注入的业务时间（补档时会指向过去/未来），
  // 拿它算锁龄会把「刚刚获取的锁」误判成陈旧，进而抢锁。
  const lock = await acquireLock(out, { nowMs: Date.now() })
  if (!lock.acquired) {
    stderr('[error] 已有另一个收集进程在跑（' + join(out, '.lock') + '）；若确认没有，请删除该文件')
    return { exitCode: 1, summary, stats: {} }
  }
  if (lock.stale) stderr('[warn] 接管了陈旧的 .lock（上一个进程可能被强杀）')
  // 长窗口补档可能超过 10 分钟的锁 stale 阈值；每 5 分钟刷新心跳。
  const heartbeat = setInterval(() => {
    touchLock(out, { nowMs: Date.now() }).catch(() => {})
  }, 5 * 60 * 1000)
  heartbeat.unref?.()

  try {
    // 0. 漏档检查 + 同日重跑保护（merge-only 不读 state，因为不碰收集时间）
    const state = mergeOnly ? null : await readState(statePath)
    let tooSoon = false
    if (state?.last_success_at && minInterval > 0) {
      const lastMs = Date.parse(state.last_success_at)
      if (Number.isFinite(lastMs) && nowMs - lastMs < minInterval * HOUR * 1000) {
        tooSoon = true
        stderr('[warn] 距上次成功运行仅 ' + ((nowMs - lastMs) / 3600000).toFixed(1) + ' 小时（下限 ' +
          minInterval + 'h），本次只更新已有条目、不新增。确实要收新帖请加 --min-interval 0')
      }
    }
    if (!skipGapCheck && state?.last_success_at) {
      const lastMs = Date.parse(state.last_success_at)
      if (Number.isFinite(lastMs) && nowMs - lastMs > windowHours * HOUR * 1000) {
        stderr('[warn] 距上次成功运行 ' + state.last_success_at + ' 已超过窗口 ' + windowHours +
          'h，本次只覆盖 [' + new Date((nowSec - windowHours * HOUR) * 1000).toISOString() + ', ' +
          new Date(nowMs).toISOString() + ']；区间 (' + state.last_success_at + ', ' +
          new Date((nowSec - windowHours * HOUR) * 1000).toISOString() + '] 未覆盖，可用 --window 补跑')
      }
    }

    // 1. 读档
    const { records, corruptLines } = await readArchive(archivePath)
    if (corruptLines > 0) stderr('[warn] 档案有 ' + corruptLines + ' 行损坏，已跳过')

    // 2. 合并 review（内存里合并；文件要落盘成功后才删）
    let reviewMerged = 0
    let reviewExists = false
    try {
      const raw = await readFile(reviewPath, 'utf8')
      reviewExists = true
      // PowerShell 的 Set-Content -Encoding utf8 会写 BOM，JSON.parse 会因此失败
      const review = JSON.parse(raw.replace(/^\uFEFF/, ''))
      const merged = mergeReview(records, review)
      reviewMerged = merged.merged
      if (merged.unknownIds.length > 0) stderr('[warn] review.json 含未知 id：' + merged.unknownIds.join(', '))
      if (merged.rejectedTags.length > 0) stderr('[warn] review.json 含词表外标签，已丢弃：' + merged.rejectedTags.join(', '))
    } catch (err) {
      if (err.code !== 'ENOENT') {
        stderr('[error] review.json 无法解析，本次不改动档案也不删除它：' + err.message)
        return { exitCode: 1, summary, stats: {} }
      }
    }

    // 2b. --merge-only：只合并标签、刷新 new.json 并重渲染；不联网、不写 .state.json，
    //     所以不会像 --top 0 那样把下一次正常收集推进「间隔不足」。
    if (mergeOnly) {
      if (reviewExists) await writeArchiveAtomic(archivePath, records)
      const pending = [...records.values()].filter((r) => r.tag_status === 'pending')
        .sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0))
      await writeFile(newPath, JSON.stringify(pending, null, 2), 'utf8')
      summary.pending = pending.length
      if (reviewExists) await unlink(reviewPath)
      if (render) {
        try {
          await runRender({ out, now: new Date(nowMs).toISOString(), stdout, stderr })
        } catch (err) {
          stderr('[warn] index.html 生成失败（档案已正常写入）：' + (err?.message ?? String(err)))
        }
      }
      stdout('[collect] --merge-only：合并 ' + reviewMerged + ' 条标签；档案 ' + records.size +
        ' 条（pending ' + summary.pending + ' 条）')
      return {
        exitCode: 0, summary,
        stats: { fetched: 0, corruptLines, reviewMerged, nbHits: 0, nbPages: 0 },
      }
    }

    // 3. 拉取主窗口 + 3b 新鲜窗口
    const main = await fetchAll({
      fixture, nowSec, windowHours, minPoints: 3, maxPages, stderr,
    })
    const mergedHits = new Map()
    for (const hit of main.hits) mergedHits.set(String(hit.objectID), hit)

    if (freshWindow > 0) {
      const fresh = await fetchAll({
        fixture, nowSec, windowHours: freshWindow, minPoints: freshPts, maxPages: null, stderr,
      })
      for (const hit of fresh.hits) {
        if (!mergedHits.has(String(hit.objectID))) mergedHits.set(String(hit.objectID), hit)
      }
    }
    const allHits = [...mergedHits.values()]

    // 4. 算分与清洗
    const scored = []
    let future = 0
    for (const hit of allHits) {
      const createdAt = Number(hit.created_at_i ?? 0)
      if (!Number.isFinite(createdAt) || createdAt <= 0) continue
      if (createdAt > nowSec) { future += 1; continue } // 时钟异常：跳过，避免负年龄
      const s = scoreStory(hit, nowMs)
      if (s.gravity < minGravity) continue
      scored.push({ hit, s })
    }
    if (future > 0) stderr('[warn] ' + future + ' 条的 created_at_i 晚于 --now，已跳过（疑似时钟异常）')

    // 5-7. 更新已有 + 新增
    const candidates = scored.map(({ hit }) => hit)
    const existing = records
    for (const { hit, s } of scored) {
      const id = String(hit.objectID)
      const record = existing.get(id)
      if (record === undefined) continue
      record.points = Number(hit.points ?? 0)
      record.comments = Number(hit.num_comments ?? 0)
      record.score = Number(s.score.toFixed(2))
      record.signals = { gravity: Number(s.gravity.toFixed(4)), discussion_rate: Number(s.discussion_rate.toFixed(4)) }
      record.last_seen = new Date(nowMs).toISOString()
      record.observations = Number(record.observations ?? 0) + 1
      summary.updated += 1
    }

    const { picked, skipped } = tooSoon
      ? { picked: [], skipped: 0 }
      : selectNew({ candidates, existing, top, lateReserve, nowMs })
    summary.skipped = skipped
    summary.overThreshold = scored.filter(({ hit }) => !existing.has(String(hit.objectID))).length
    const pickedIds = new Set(picked.map((h) => String(h.objectID)))
    const skippedScores = scored
      .filter(({ hit }) => !pickedIds.has(String(hit.objectID)) && !records.has(String(hit.objectID)))
      .map(({ s }) => s.score)
    summary.maxSkippedScore = skippedScores.length > 0 ? Math.max(...skippedScores) : null

    // duplicate_of：查档 + 本轮已入选，指向 first_seen 最早、id 字典序最小
    const keyIndex = new Map() // url_key -> [{id, first_seen}]
    for (const record of records.values()) {
      if (!record.url_key || String(record.url_key).startsWith('hn:')) continue
      const list = keyIndex.get(record.url_key) ?? []
      list.push({ id: String(record.id), first_seen: record.first_seen })
      keyIndex.set(record.url_key, list)
    }

    const isoNow = new Date(nowMs).toISOString()
    for (const hit of picked) {
      const id = String(hit.objectID)
      const key = urlKey(hit.url, id)
      const isAsk = key.startsWith('hn:')
      const { gravity, discussion_rate, score } = scoreStory(hit, nowMs)

      let duplicateOf = null
      if (!isAsk) {
        const list = keyIndex.get(key) ?? []
        if (list.length > 0) {
          const sorted = [...list].sort((a, b) => {
            const byTime = String(a.first_seen).localeCompare(String(b.first_seen))
            return byTime !== 0 ? byTime : String(a.id).localeCompare(String(b.id))
          })
          duplicateOf = sorted[0].id
        }
        list.push({ id, first_seen: isoNow })
        keyIndex.set(key, list)
      }

      records.set(id, {
        id,
        title: hit.title ?? '',
        url: hit.url ?? null,
        url_key: key,
        hn_url: 'https://news.ycombinator.com/item?id=' + id,
        duplicate_of: duplicateOf,
        author: hit.author ?? '',
        points: Number(hit.points ?? 0),
        comments: Number(hit.num_comments ?? 0),
        created_at: new Date(Number(hit.created_at_i) * 1000).toISOString(),
        first_seen: isoNow,
        last_seen: isoNow,
        observations: 1,
        score: Number(score.toFixed(2)),
        signals: { gravity: Number(gravity.toFixed(4)), discussion_rate: Number(discussion_rate.toFixed(4)) },
        tag_status: 'pending',
        tags: [],
        note: '',
      })
      summary.added += 1
    }

    // 8. 落盘（严格顺序：archive → state/new）
    await writeArchiveAtomic(archivePath, records)
    await writeState(statePath, { last_success_at: isoNow, schema_version: 2 })

    const pending = [...records.values()].filter((r) => r.tag_status === 'pending')
      .sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0))
    await writeFile(newPath, JSON.stringify(pending, null, 2), 'utf8')
    summary.pending = pending.length

    if (reviewExists) await unlink(reviewPath)

    // 8b. 重新生成 index.html。档案此时已落盘成功，所以渲染失败只降级为告警，
    //     绝不能让整轮收集因此报错退出。
    if (render) {
      try {
        await runRender({ out, now: isoNow, stdout, stderr })
      } catch (err) {
        stderr('[warn] index.html 生成失败（档案已正常写入）：' + (err?.message ?? String(err)))
      }
    }

    // 9. 交棒
    if (top === 0) {
      stdout('[collect] --top 0：只打标不新增；过阈值候选 ' + summary.overThreshold +
        ' 条未入库，档案 ' + records.size + ' 条（pending ' + summary.pending + ' 条）')
    } else if (tooSoon) {
      stdout('[collect] 本次为「间隔不足」的更新运行：不新增条目（--min-interval ' + minInterval +
        'h）；过阈值候选 ' + summary.overThreshold + ' 条待下次入库')
    } else {
      stdout('[collect] 过阈值 ' + summary.overThreshold + ' 条（新增候选）/ 入库 ' + summary.added +
        ' 条 / 未入库 ' + summary.skipped + ' 条' +
        (summary.maxSkippedScore === null ? '' : '（未入库最高分 ' + summary.maxSkippedScore.toFixed(1) + '）'))
    }
    stdout('[collect] 更新已有 ' + summary.updated + ' 条；档案共 ' + records.size +
      ' 条，其中 pending ' + summary.pending + ' 条；待打标队列 ' + newPath)
    if (summary.skipped > 0 && top > 0){
      stdout('[collect] 未入库的是本轮排在 top ' + top + ' 之外的高分帖；想收更多请调 --top')
    }

    return {
      exitCode: 0, summary,
      stats: {
        fetched: allHits.length, corruptLines, reviewMerged,
        nbHits: main.nbHits, nbPages: main.nbPages,
      },
    }
  } catch (err) {
    stderr('[error] ' + (err?.message ?? String(err)))
    return { exitCode: 1, summary, stats: {} }
  } finally {
    clearInterval(heartbeat)
    await releaseLock(out)
  }
}

// ── CLI 入口 ────────────────────────────────────────────────────────────────

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (err) {
    process.stderr.write('[error] ' + err.message + '\n')
    process.exit(2)
  }
  if (args.help) {
    process.stdout.write(HELP_TEXT)
    process.exit(0)
  }
  const result = await runCollect(args)
  process.exit(result.exitCode)
}

/** CLI 入口（可注入 stdout/stderr，便于测试）。返回退出码，不调用 process.exit。 */
export async function runCli(argv, io = {}) {
  const stdout = io.stdout ?? ((s) => process.stdout.write(s + '\n'))
  const stderr = io.stderr ?? ((s) => process.stderr.write(s + '\n'))
  let args
  try {
    args = parseArgs(argv)
  } catch (err) {
    stderr('[error] ' + err.message)
    return 2
  }
  if (args.help) {
    stdout(HELP_TEXT)
    return 0
  }
  const result = await runCollect({ ...args, stdout, stderr })
  return result.exitCode
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) await main()
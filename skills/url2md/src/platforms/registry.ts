import { PLATFORM_IDS, type PlatformId, type Platforms } from '../config/schema.ts'
import type { definePlatform } from './define.ts'
import { wechat } from './wechat.ts'
import { zhihu } from './zhihu.ts'
import { jianshu } from './jianshu.ts'
import { bilibili } from './bilibili.ts'
import { sspai } from './sspai.ts'
import { reddit } from './reddit.ts'
import { x } from './x.ts'
import { generic } from './generic.ts'

export const registry = {
  wechat, zhihu, jianshu, bilibili, sspai, reddit, x, generic,
} satisfies Record<PlatformId, ReturnType<typeof definePlatform>>

// 页面提取只接收可序列化的配置，不传递 Adapter 函数。
export const PLATFORMS = Object.fromEntries(
  PLATFORM_IDS.map(id => [id, registry[id].config]),
) as Platforms

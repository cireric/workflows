import { lstat, mkdir, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { expandHome } from '../paths.ts'
import { isAccessRestricted } from '../errors.ts'
import { BlockList, isIP } from 'node:net'
import { lookup } from 'node:dns/promises'
import type { Config } from '../config/schema.ts'
import { redactTextUrls, redactUrl } from '../url.ts'

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_IMAGES = 100

const privateV4 = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  privateV4.addSubnet(network, prefix, 'ipv4')
}

const privateV6 = new BlockList()
for (const [network, prefix] of [
  ['::', 96],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2002::', 16],
  ['::ffff:0:0', 96],
] as const) {
  privateV6.addSubnet(network, prefix, 'ipv6')
}

export function isPrivateIp(address: string): boolean {
  const host = address.toLowerCase().replace(/^\[|\]$/g, '')
  const family = isIP(host)
  if (family === 4) return privateV4.check(host, 'ipv4')
  if (family === 6) return host.startsWith('::ffff:') || privateV6.check(host, 'ipv6')
  return false
}

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  return isIP(host) !== 0 && isPrivateIp(host)
}

export function isSafeImageUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    if (url.username || url.password) return false
    return !isPrivateHost(url.hostname)
  } catch {
    return false
  }
}

export function detectImageType(data: Uint8Array, contentType: string | null): string | undefined {
  const type = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  if (!type.startsWith('image/')) return undefined
  const byte = (index: number) => data[index] ?? -1
  const ascii = (start: number, length: number) =>
    String.fromCharCode(...data.slice(start, start + length))
  let detected: string | undefined
  if (byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff) detected = 'jpg'
  else if (byte(0) === 0x89 && byte(1) === 0x50 && byte(2) === 0x4e && byte(3) === 0x47) detected = 'png'
  else if (ascii(0, 3) === 'GIF') detected = 'gif'
  else if (ascii(0, 2) === 'BM') detected = 'bmp'
  else if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') detected = 'webp'
  else if (ascii(0, 4) === 'II*\0' || ascii(0, 4) === 'MM\0*') detected = 'tiff'
  else if (type === 'image/svg+xml') {
    const head = new TextDecoder().decode(data.slice(0, 1024)).toLowerCase()
    if (head.includes('<svg')) detected = 'svg'
  }
  if (!detected) return undefined
  const aliases: Record<string, string[]> = {
    jpg: ['image/jpeg', 'image/jpg'],
    png: ['image/png'],
    gif: ['image/gif'],
    bmp: ['image/bmp'],
    webp: ['image/webp'],
    tiff: ['image/tiff'],
    svg: ['image/svg+xml'],
  }
  return aliases[detected]?.includes(type) ? detected : undefined
}

async function readBody(response: Response): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel()
      throw new Error('image exceeds size limit')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isPrivateHost(host)) throw new Error('private image host')
  if (isIP(host) !== 0) return
  const addresses = await lookup(host, { all: true, verbatim: true })
  if (addresses.some(({ address }) => isPrivateIp(address))) throw new Error('private image host')
}

export async function downloadImages(
  urls: string[],
  outputDir: string,
  referer: string,
  config: Config,
  blockedOrigins = new Set<string>(),
): Promise<{ imageMap: Record<string, string>; warnings: string[] }> {
  const imageMap: Record<string, string> = {}
  const warnings = new Set<string>()
  if (!urls.length) return { imageMap, warnings: [] }
  const outputRoot = resolve(outputDir)
  const configured = resolve(outputRoot, expandHome(config.images_dir || 'images'))
  const relativeToRoot = relative(outputRoot, configured)
  if (relativeToRoot === '..' || relativeToRoot.startsWith(`..${sep}`) || isAbsolute(relativeToRoot)) {
    throw new Error('images_dir must be inside output_dir')
  }
  await mkdir(outputRoot, { recursive: true })
  const root = await realpath(outputRoot)
  let parent = root
  for (const part of relativeToRoot.split(sep).filter(Boolean)) {
    parent = join(parent, part)
    try {
      await mkdir(parent)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    if (!(await lstat(parent)).isDirectory() || await realpath(parent) !== parent) {
      throw new Error('images_dir must be inside output_dir without symlinks')
    }
  }
  const targetDir = join(parent, randomUUID())
  if (urls.length > MAX_IMAGES) warnings.add('image_limit_reached')
  const limited = urls.slice(0, MAX_IMAGES)
  let index = 0
  for (const url of limited) {
    if (!url || !isSafeImageUrl(url)) {
      warnings.add('image_unsafe')
      continue
    }
    const target = new URL(url)
    if (blockedOrigins.has(target.origin)) {
      warnings.add('image_access_restricted')
      continue
    }
    try {
      await assertPublicHost(target)
      const response = await fetch(url, {
        redirect: 'error',
        headers: {
          Referer: redactUrl(referer),
          ...(config.user_agent ? { 'User-Agent': config.user_agent } : {}),
        },
        signal: AbortSignal.timeout(config.image_download_timeout * 1_000),
      })
      if (isAccessRestricted(response.status)) {
        blockedOrigins.add(target.origin)
        warnings.add(`image_http_${response.status}`)
      }
      const length = Number(response.headers.get('content-length') ?? 0)
      if (!response.ok || length > MAX_IMAGE_BYTES) {
        await response.body?.cancel()
        throw new Error(response.ok ? 'image exceeds size limit' : `HTTP ${response.status}`)
      }
      const data = await readBody(response)
      const ext = detectImageType(data, response.headers.get('content-type'))
      if (!ext) throw new Error('response is not a supported image')
      if (!index) await mkdir(targetDir)
      index += 1
      const path = join(targetDir, `img_${String(index).padStart(3, '0')}.${ext}`)
      await writeFile(path, data, { flag: 'wx' })
      imageMap[url] = relative(root, path).split('\\').join('/')
    } catch (error) {
      warnings.add('image_download_failed')
      console.warn(
        `image failed ${target.hostname}: ${redactTextUrls(error instanceof Error ? error.message : String(error))}`,
      )
    }
  }
  return { imageMap, warnings: [...warnings] }
}

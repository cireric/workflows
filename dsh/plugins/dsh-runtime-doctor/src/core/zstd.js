/**
 * Zstandard frame scanner for DSH session logs.
 * @module dsh-runtime-doctor/core/zstd
 */
import { zstdDecompressSync } from 'node:zlib'

const ZSTD_MAGIC = 0xfd2fb528
const SKIPPABLE_MIN = 0x184d2a50
const SKIPPABLE_MAX = 0x184d2a5f

export function scanZstdFrames(buffer, maxFrames = Number.POSITIVE_INFINITY) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const frames = []
  let offset = 0
  const length = bytes.byteLength
  const torn = start => ({ frames: [...frames], ...(start === undefined ? {} : { tornStart: start }), error: 'truncated' })
  if (length < 4) return { frames, error: 'not-zstd' }
  if (view.getUint32(0, true) !== ZSTD_MAGIC) return { frames, error: 'not-zstd' }
  while (offset < length) {
    const start = offset
    if (length - offset < 4) return torn(start)
    const magic = view.getUint32(offset, true)
    if (magic >= SKIPPABLE_MIN && magic <= SKIPPABLE_MAX) {
      if (length - offset < 8) return torn(start)
      const size = view.getUint32(offset + 4, true)
      const end = offset + 8 + size
      if (end > length) return torn(start)
      offset = end
      continue
    }
    if (magic !== ZSTD_MAGIC) return { frames: [...frames], tornStart: start, error: 'invalid-magic' }
    offset += 4
    if (length - offset < 1) return torn(start)
    const descriptor = view.getUint8(offset)
    offset += 1
    if ((descriptor & 0x18) !== 0) return { frames: [...frames], error: 'reserved-header' }
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 0x20) !== 0
    const checksum = (descriptor & 0x04) !== 0
    const dictionaryFlag = descriptor & 0x03
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    if (length - offset < remainingHeaderBytes) return torn(start)
    offset += remainingHeaderBytes
    for (;;) {
      if (length - offset < 3) return torn(start)
      const blockHeader = view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getUint8(offset + 2) << 16)
      offset += 3
      const lastBlock = (blockHeader & 1) !== 0
      const blockType = (blockHeader >>> 1) & 0x03
      const blockSize = blockHeader >>> 3
      if (blockType === 0x03) return { frames: [...frames], error: 'reserved-block' }
      const payloadBytes = blockType === 0x01 ? 1 : blockSize
      if (length - offset < payloadBytes) return torn(start)
      offset += payloadBytes
      if (lastBlock) break
    }
    if (checksum) {
      if (length - offset < 4) return torn(start)
      offset += 4
    }
    frames.push({ start, end: offset })
    if (frames.length >= maxFrames) break
  }
  return { frames }
}

export function decompressFrame(buffer, frame) {
  return zstdDecompressSync(buffer.subarray(frame.start, frame.end))
}

export function countEventTypes(text) {
  const counts = {}
  let total = 0
  let turnStarts = 0
  let turnEnds = 0
  let headerValid = false
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '') continue
    if (!headerValid && total === 0) headerValid = line.startsWith('{"type":"session"')
    total += 1
    const type = /"type":"([^"]+)"/.exec(line)?.[1]
    if (type === undefined) continue
    counts[type] = (counts[type] ?? 0) + 1
    if (type === 'turn/start') turnStarts += 1
    if (type === 'turn/end') turnEnds += 1
  }
  return { total, turnStarts, turnEnds, counts, headerValid }
}

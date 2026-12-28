import { createHash, createPublicKey, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ReleaseAsset } from '../updates.ts'
import { otaPublicKey } from './ota-key.ts'

const min = 16 * 1024
const max = 128 * 1024
export const manifestLimit = 8 * 1024 * 1024
const delimiter = Buffer.from([0x39, 0xca])
type Block = [number, string]
export type OtaManifest = {
  format: 1
  platform: 'win32-x64'
  version: string
  name: string
  size: number
  digest: string
  blocks: Block[]
}
export type Envelope = { payload: OtaManifest; signature: string | null }
export type DeltaPlan = {
  size: number
  ranges: [number, number][] // half-open offsets in the new installer
  offsets: number[] // in the base, or -1 for a downloaded block
}
export const manifestBytes = (payload: OtaManifest) => Buffer.from(JSON.stringify(payload))
export function verifyManifest(envelope: unknown, file: ReleaseAsset, version: string, key = otaPublicKey) {
  const { payload: p, signature } = (envelope ?? {}) as Envelope
  if (
    !p ||
    p.format !== 1 ||
    p.platform !== 'win32-x64' ||
    p.version !== version ||
    p.name !== 'Luneta-' + version + '-Setup.exe' ||
    p.name !== file.name ||
    p.size !== file.size ||
    p.digest !== file.digest ||
    !Array.isArray(p.blocks) ||
    !p.blocks.length ||
    p.blocks.length > Math.ceil(p.size / min) ||
    typeof signature !== 'string' ||
    !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
    !verify(
      null,
      manifestBytes(p),
      createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }),
      Buffer.from(signature, 'base64'),
    )
  )
    throw Error('Invalid OTA signature')
  let bytes = 0
  for (const block of p.blocks) {
    if (
      !Array.isArray(block) ||
      block.length !== 2 ||
      !Number.isInteger(block[0]) ||
      block[0] <= 0 ||
      block[0] > max ||
      (block[0] < min && block !== p.blocks.at(-1)) ||
      typeof block[1] !== 'string' ||
      !/^[A-Za-z0-9+/]{43}=$/.test(block[1])
    )
      throw Error('Invalid OTA block')
    bytes += block[0]
  }
  if (bytes !== p.size) throw Error('Invalid OTA size')
  return p
}

// A boundary depends on content, so adding bytes to one file need not shift every later block.
async function scan(path: string) {
  const info = await lstat(path)
  if (!info.isFile() || info.size < 1 || info.size > 2 ** 31) throw Error('Invalid installer')
  const blocks: Block[] = []
  const hash = createHash('sha256')
  let tail = Buffer.alloc(0),
    size = 0
  function emit(b: Buffer) {
    size += b.length
    blocks.push([b.length, createHash('sha256').update(b).digest('base64')])
  }
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024, end: info.size - 1 })) {
    hash.update(chunk)
    const data = Buffer.concat([tail, chunk])
    let start = 0
    while (data.length - start >= max || size + data.length - start === info.size) {
      if (start === data.length) break
      const window = data.subarray(start, start + max)
      const boundary = window.indexOf(delimiter, min)
      const length = boundary < 0 ? window.length : boundary + delimiter.length
      emit(window.subarray(0, length))
      start += length
    }
    tail = data.subarray(start)
  }
  if (size !== info.size) throw Error('Incomplete installer')
  return { size, digest: 'sha256:' + hash.digest('hex'), blocks }
}
export async function buildManifest(path: string, version: string): Promise<OtaManifest> {
  return {
    format: 1,
    platform: 'win32-x64',
    version,
    name: 'Luneta-' + version + '-Setup.exe',
    ...(await scan(path)),
  }
}
export async function planDelta(base: string, target: OtaManifest): Promise<DeltaPlan> {
  if (!(await lstat(dirname(base))).isDirectory()) throw Error('Invalid cache')
  const index = new Map<string, number>()
  let at = 0
  for (const [length, digest] of (await scan(base)).blocks) {
    index.set(digest, at)
    at += length
  }
  const plan: DeltaPlan = { size: 0, ranges: [], offsets: [] }
  at = 0
  for (const [length, digest] of target.blocks) {
    const offset = index.get(digest)
    plan.offsets.push(offset ?? -1)
    if (offset === undefined) {
      const last = plan.ranges.at(-1)
      if (last && last[1] === at) last[1] += length
      else plan.ranges.push([at, at + length])
      plan.size += length
    }
    at += length
  }
  return plan
}

// The patch is the concatenation of the requested ranges in target order.
export async function assembleDelta(
  base: string,
  target: OtaManifest,
  plan: DeltaPlan,
  patch: string,
  temp: string,
) {
  if (!(await lstat(dirname(base))).isDirectory() || !(await lstat(base)).isFile())
    throw Error('Invalid cache')
  const old = await open(base, 'r')
  try {
    const changes = await open(patch, 'r')
    try {
      const out = await open(temp, 'wx', 0o600)
      try {
        let cursor = 0
        const buffer = Buffer.allocUnsafe(max)
        for (const [i, [length, digest]] of target.blocks.entries()) {
          const offset = plan.offsets[i]
          const file = offset < 0 ? changes : old
          const position = offset < 0 ? cursor : offset
          const data = buffer.subarray(0, length)
          let done = 0
          while (done < length) {
            const { bytesRead } = await file.read(data, done, length - done, position + done)
            if (!bytesRead) throw Error('Short OTA block')
            done += bytesRead
          }
          if (createHash('sha256').update(data).digest('base64') !== digest) throw Error('Invalid OTA data')
          await out.writeFile(data)
          if (offset < 0) cursor += length
        }
        if (cursor !== plan.size) throw Error('Incorrect patch length')
        await out.sync()
      } finally {
        await out.close()
      }
    } finally {
      await changes.close()
    }
  } finally {
    await old.close()
  }
}

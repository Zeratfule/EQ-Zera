// Hand-written zips of synthetic map files for the Brewall map pack tests (tests/mapPack.test.mts,
// tests/e2e/map-pack.e2e.mts). No Brewall bytes are committed: he publishes no licence.
// The writer is speechVcRuntime.test.mts's, deflate only, CRCs zero (the reader never checks them).

import { deflateRawSync } from 'node:zlib'
import { MIN_FILES } from '../src/main/mapPack/archive'

export interface ZipInput {
  name: string
  body: Buffer
  /** Lie about the inflated size (a zip bomb declares less than it holds). */
  declared?: number
  /** 0 = stored, 8 = deflate (the default). */
  method?: 0 | 8
}

export function buildZip(files: readonly ZipInput[]): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const method = file.method ?? 8
    const payload = method === 0 ? file.body : deflateRawSync(file.body)
    const size = file.declared ?? file.body.length
    const name = Buffer.from(file.name, 'utf8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x0403_4b50, 0)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(payload.length, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, payload)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x0201_4b50, 0)
    dir.writeUInt16LE(method, 10)
    dir.writeUInt32LE(payload.length, 20)
    dir.writeUInt32LE(size, 24)
    dir.writeUInt16LE(name.length, 28)
    dir.writeUInt32LE(offset, 42)
    central.push(dir, name)
    offset += 30 + name.length + payload.length
  }
  const cd = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x0605_4b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, eocd])
}

export const mapText = (i: number, tag: string): Buffer =>
  Buffer.from(`L 0.0, 0.0, 0.0, ${String(i)}.0, 1.0, 0.0, 0, 0, 0\r\nP 1.0, 2.0, 3.0, 127, 64, 0, 2, ${tag}_${String(i)}\r\n`, 'latin1')

/**
 * A plausible pack of `count` files; `tag` changes every map's bytes. Like the real one it also
 * carries EMPTY layer files (brewall-20240109.zip has 19), one deflated and one stored, and one
 * stored map.
 */
export function packFiles(tag: string, count = MIN_FILES + 20): ZipInput[] {
  const maps = Array.from({ length: count - 3 }, (_, i): ZipInput => ({ name: `zone${String(i)}.txt`, body: mapText(i, tag) }))
  return [
    ...maps,
    { name: 'zone0_3.txt', body: Buffer.alloc(0) },
    { name: 'zone1_3.txt', body: Buffer.alloc(0), method: 0 },
    { name: 'stored.txt', body: mapText(999, tag), method: 0 }
  ]
}

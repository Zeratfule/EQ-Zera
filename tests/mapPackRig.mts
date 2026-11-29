// The Brewall map pack test rig (tests/mapPack.test.mts, tests/mapPackSwap.test.mts): a faked
// eqmaps.info, a temp EverQuest folder with one game map, the service wired to both, and a
// fault-injecting stand-in for the folder swap's renames and manifest writes.
// Nothing here touches the network or the real game folder.

import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildZip, mapText, packFiles } from './mapPackZip.mjs'
import { packPaths, type RunState } from '../src/main/mapPack/install'
import { manifestPath } from '../src/main/mapPack/manifest'
import { realIo, type SwapIo } from '../src/main/mapPack/recover'
import { createMapPackService } from '../src/main/mapPack/run'
import type { Fetch } from '../src/main/mapPack/source'

export const ORIGIN = 'https://www.eqmaps.info'
export const up = (path: string): string => `${ORIGIN}/wp-content/uploads/${path}`

/** A Response that says where it came from (tests that need a named origin set it). */
export function from(url: string, body: BodyInit, init: ResponseInit): Response {
  const res = new Response(body, init)
  Object.defineProperty(res, 'url', { value: url })
  return res
}

export interface Site {
  index: unknown
  zips: Map<string, Buffer>
  /** Statuses to answer before the real reply, per URL. */
  failures?: Map<string, number[]>
  requests: string[]
  /** Pretend the answer came from this URL instead ('' = a response that names none). */
  answerFrom?: string
}


export function fakeFetch(site: Site): Fetch {
  return (url, init) => {
    site.requests.push(url)
    assert.equal(init?.redirect, 'error', 'no redirect is ever followed')
    const queued = site.failures?.get(url.split('?')[0] ?? url)
    const fail = queued?.shift()
    if (fail !== undefined) return Promise.resolve(from(url, 'busy', { status: fail, headers: { 'retry-after': '0' } }))
    const answeredAt = site.answerFrom ?? url
    if (url.includes('/wp-json/wp/v2/media')) return Promise.resolve(from(answeredAt, JSON.stringify(site.index), { status: 200 }))
    const zip = site.zips.get(url)
    return Promise.resolve(zip ? from(answeredAt, zip, { status: 200, headers: { 'content-length': String(zip.length) } }) : from(url, 'nope', { status: 404 }))
  }
}

export function siteWith(releases: Record<string, Buffer>): Site {
  const zips = new Map<string, Buffer>()
  const index = Object.entries(releases).map(([v, zip]) => {
    const url = up(`${v.slice(0, 4)}/${v.slice(4, 6)}/brewall-${v}.zip`)
    zips.set(url, zip)
    return { source_url: url, filesize: zip.length }
  })
  return { index, zips, requests: [] }
}


export interface Rig {
  root: string
  eqRoot: string
  maps: string
  pack: string
  site: Site
  run: RunState[]
  accepted: boolean
  /** The folder swap's renames and manifest writes; tests replace it to inject faults. */
  io: SwapIo
  service: ReturnType<typeof createMapPackService>
}

export const GAME_MAP = Buffer.from('L 1.0000, 2.0000, 3.0000,  4.0000, 5.0000, 6.0000,  0, 0, 0\r\n', 'latin1')

export function rig(site: Site): Rig {
  const root = mkdtempSync(join(tmpdir(), 'eqz-mp-'))
  const eqRoot = join(root, 'EverQuest')
  const maps = join(eqRoot, 'maps')
  mkdirSync(maps, { recursive: true })
  writeFileSync(join(maps, 'freporte.txt'), GAME_MAP)
  writeFileSync(join(eqRoot, 'eqgame.exe'), 'MZ')
  const r: Rig = { root, eqRoot, maps, pack: join(maps, 'Brewall'), site, run: [], accepted: true, io: realIo, service: null as never }
  r.service = createMapPackService({
    paths: () => packPaths(eqRoot, join(root, 'userData')),
    source: () => ({ fetch: fakeFetch(site), origin: ORIGIN, sleep: () => Promise.resolve() }),
    runState: () => r.run.shift() ?? 'clear',
    accepted: () => r.accepted,
    now: () => new Date('2026-11-28T12:00:00Z'),
    io: { rename: (a, b) => r.io.rename(a, b), writeManifest: (u, m) => { r.io.writeManifest(u, m) } }
  })
  return r
}

export const leftovers = (r: Rig): string[] => readdirSync(r.eqRoot).filter((n) => n.startsWith('.eqzera'))
export const gameMapIntact = (r: Rig): boolean => readFileSync(join(r.maps, 'freporte.txt')).equals(GAME_MAP)


/** Real disk operations, except the n-th rename / manifest write (1-based) the predicates name. */
export function faulty(fail: { rename?: (n: number) => boolean; write?: (n: number) => boolean }, code = 'EPERM'): SwapIo {
  let renames = 0
  let writes = 0
  const boom = (what: string, n: number): Error => Object.assign(new Error(`${what} ${String(n)} failed`), { code })
  return {
    rename: (a, b) => {
      renames += 1
      return fail.rename?.(renames) === true ? Promise.reject(boom('rename', renames)) : realIo.rename(a, b)
    },
    writeManifest: (u, m) => {
      writes += 1
      if (fail.write?.(writes) === true) throw boom('write', writes)
      realIo.writeManifest(u, m)
    }
  }
}

/** v1 installed, the player has edited zone1.txt, and v2 is on the site. */
export async function updateReady(): Promise<Rig> {
  const site = siteWith({ '20240109': buildZip(packFiles('a')) })
  const r = rig(site)
  assert.ok((await r.service.install()).ok)
  writeFileSync(join(r.pack, 'zone1.txt'), 'P 0, 0, 0, 1, 1, 1, 2, My_camp\r\n')
  const next = siteWith({ '20250301': buildZip(packFiles('b')) })
  site.index = next.index
  for (const [k, v] of next.zips) site.zips.set(k, v)
  return r
}

/** v1 is what is on disk and what the card says, with the player's edit, and nothing left over. */
export async function stillV1(r: Rig, why: string): Promise<void> {
  const v = await r.service.view()
  assert.equal(v.state, 'installed', why)
  assert.equal(v.installed?.version, '20240109', `${why}: the card names the release on disk`)
  assert.equal(readFileSync(join(r.pack, 'zone5.txt'), 'latin1'), mapText(5, 'a').toString('latin1'), why)
  assert.match(readFileSync(join(r.pack, 'zone1.txt'), 'latin1'), /My_camp/, `${why}: the player's file survived`)
  assert.deepEqual(leftovers(r), [], why)
  assert.equal(readFileSync(manifestPath(join(r.root, 'userData')), 'utf8').includes('pending'), false, why)
}


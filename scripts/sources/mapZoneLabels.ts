/**
 * Zone-line labels from EverQuest map files, for the travel graph's cross-check.
 *
 * Map files label their zone lines as points: `P 2375.5, -1304.3, -5.1, 150, 0, 200, 3,
 * to_The_Western_Plains_of_Karana`. This reads them READ ONLY, from whatever map folder it is
 * pointed at (the game's own `maps` folder, and its `Brewall` pack when present), and resolves
 * the label's zone name through the shared zone table.
 *
 * MAP COORDINATES ARE NEGATED /loc (src/renderer/src/features/maps/mapGeometry.ts `mapFromLoc`:
 * mapX = -ew, mapY = -ns), so a label at (mx, my) is the /loc (ns = -my, ew = -mx).
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { zoneShortNameFromCatalog } from '../../src/shared/zones'

export interface ZoneLabel {
  from: string
  to: string
  ns: number
  ew: number
  z: number
}

const LABEL_RE = /^P\s*(-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+),\s*\d+,\s*\d+,\s*\d+,\s*\d+,\s*to_(.+)$/i

/** The label's zone words: `to_The_Western_Plains_of_Karana` -> `The Western Plains of Karana`. */
function labelZone(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\s+\d+$/, '').trim()
}

interface RawLabel {
  from: string
  name: string
  mx: number
  my: number
  mz: number
}

/** Every `to_` label in every `<short>.txt` / `<short>_N.txt` of every folder that exists. */
function rawLabels(dirs: readonly string[], shorts: readonly string[]): RawLabel[] {
  const out: RawLabel[] = []
  const files: [string, string][] = []
  for (const dir of dirs.filter((d) => existsSync(d))) {
    const names = readdirSync(dir)
    for (const short of shorts) {
      const want = new RegExp(`^${short}(_[1-3])?\\.txt$`, 'i')
      for (const n of names.filter((x) => want.test(x))) files.push([short, join(dir, n)])
    }
  }
  for (const [from, file] of files) {
    for (const line of readFileSync(file, 'latin1').split(/\r?\n/)) {
      const m = LABEL_RE.exec(line.trim())
      if (m) out.push({ from, name: labelZone(m[4] ?? ''), mx: Number(m[1]), my: Number(m[2]), mz: Number(m[3]) })
    }
  }
  return out
}

/** The zone-line labels for every zone in `shorts` whose name resolves to another zone. */
export function readZoneLabels(dirs: readonly string[], shorts: readonly string[]): ZoneLabel[] {
  const out: ZoneLabel[] = []
  for (const r of rawLabels(dirs, shorts)) {
    const to = zoneShortNameFromCatalog(r.name)
    if (to !== null && to !== r.from) out.push({ from: r.from, to, ns: -r.my, ew: -r.mx, z: r.mz })
  }
  return out
}

/** Labels whose zone name did not resolve, for the run's report (so table gaps are visible). */
export function unresolvedLabels(dirs: readonly string[], shorts: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const r of rawLabels(dirs, shorts)) {
    if (zoneShortNameFromCatalog(r.name) !== null) continue
    out.set(r.from, [...(out.get(r.from) ?? []), r.name])
  }
  return out
}

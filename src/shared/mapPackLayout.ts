// ============================================================================
// mapPackLayout - fitting the in-game map pack's labels to ONE zone's shipped map, and the bytes.
// ============================================================================
//
// ./mapPackLabels.ts decides which things are notable; this decides what survives on a given map
// and how it is written:
//   1. drop a label the shipped map already has (same name within ALREADY_ON_MAP_RADIUS) or one
//      that falls off the zone's own geometry (10% margin);
//   2. keep only the kinds the player switched on;
//   3. MERGE different names at one spot (within SAME_SPOT) into ONE label, "A_/_B", so two marks
//      never sit on one pixel (the review measured 911 exact overlaps in the first cut);
//   4. write `P` records the way the game's default maps do.
//
// Colours follow the Brewall / eqmaps.info conventions the shipped labels use
// (docs/plans/map-viewer.md section 2.4): Named 127,64,0 (loot and rare); quest giver 0,127,127;
// ground spawn 0,0,240 at size 1 with a `GS:_` prefix.

import type { MapPackCategories, MapPackCategory } from './mapPack'
import { MAX_LABEL, PRIORITY, nameKey, zeroless, type PackLabel } from './mapPackLabels'

/** Colour and text size per kind. */
export const PACK_STYLE: Readonly<Record<MapPackCategory, { r: number; g: number; b: number; size: 1 | 2 | 3 }>> = {
  loot: { r: 127, g: 64, b: 0, size: 2 },
  rare: { r: 127, g: 64, b: 0, size: 2 },
  quest: { r: 0, g: 127, b: 127, size: 2 },
  ground: { r: 0, g: 0, b: 240, size: 1 }
}

/** Different names closer than this (map units) are drawn as one label. */
export const SAME_SPOT = 15

/** How near a shipped label must be (map units) to count as the same thing. */
export const ALREADY_ON_MAP_RADIUS = 100

/** A label already on the shipped map: where, and what it says. */
export interface ShippedPoint {
  x: number
  y: number
  label: string
}

/** The extent of the zone's own geometry, in map units. */
export interface PackBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** Does the shipped label name the thing `key` names? Containment either way, both sides >= 4. */
function sameName(key: string, shipped: string): boolean {
  if (key.length < 4 || shipped.length < 4) return key === shipped
  return shipped.includes(key) || key.includes(shipped)
}

/** Is a label (near) the zone's own map? A 10% margin keeps a point on the edge of a wall. */
function onMap(l: PackLabel, b: PackBounds | null): boolean {
  if (b === null) return true
  const mx = (b.maxX - b.minX) * 0.1
  const my = (b.maxY - b.minY) * 0.1
  return l.x >= b.minX - mx && l.x <= b.maxX + mx && l.y >= b.minY - my && l.y <= b.maxY + my
}

export interface FitResult {
  kept: PackLabel[]
  alreadyOnMap: number
  offMap: number
}

/** Drop what the shipped map already labels and what falls off it. `bounds` null = nothing to judge by. */
export function fitToMap(labels: readonly PackLabel[], shipped: readonly ShippedPoint[], bounds: PackBounds | null): FitResult {
  const near = shipped.map((p) => ({ x: p.x, y: p.y, key: nameKey(p.label) }))
  const kept: PackLabel[] = []
  let alreadyOnMap = 0
  let offMap = 0
  for (const l of labels) {
    if (!onMap(l, bounds)) {
      offMap += 1
      continue
    }
    const dup = near.some((p) => Math.hypot(p.x - l.x, p.y - l.y) <= ALREADY_ON_MAP_RADIUS && sameName(l.key, p.key))
    if (dup) alreadyOnMap += 1
    else kept.push(l)
  }
  return { kept, alreadyOnMap, offMap }
}

/** "A_/_B_/_C", or "A_(+2_more)" when the whole would pass MAX_LABEL. */
export function mergedText(texts: readonly string[]): string {
  const all = texts.join('_/_')
  if (texts.length === 1 || all.length <= MAX_LABEL) return all.slice(0, MAX_LABEL)
  const more = `_(+${String(texts.length - 1)}_more)`
  return `${texts[0].slice(0, MAX_LABEL - more.length)}${more}`
}

/**
 * One label per spot: different names within SAME_SPOT of a group's first label become one label at
 * that (stated) point, in the highest-priority kind's colour. Order: priority, then input order.
 */
export function mergeSpots(labels: readonly PackLabel[]): PackLabel[] {
  const sorted = [...labels].sort((a, b) => PRIORITY[a.category] - PRIORITY[b.category])
  const groups: PackLabel[][] = []
  for (const l of sorted) {
    const g = groups.find((grp) => Math.hypot(grp[0].x - l.x, grp[0].y - l.y) < SAME_SPOT)
    if (g === undefined) groups.push([l])
    else if (!g.some((x) => x.key === l.key)) g.push(l)
  }
  return groups.map((g) => (g.length === 1 ? g[0] : { ...g[0], text: mergedText(g.map((x) => x.text)), key: g.map((x) => x.key).join('+') }))
}

/** What one zone's file holds with these kinds, and what the data could place there per kind. */
export interface ZoneLayout {
  labels: PackLabel[]
  byCategory: Record<MapPackCategory, number>
  alreadyOnMap: number
  offMap: number
}

export function layoutZone(candidates: readonly PackLabel[], shipped: readonly ShippedPoint[], bounds: PackBounds | null, categories: MapPackCategories): ZoneLayout {
  const fit = fitToMap(candidates, shipped, bounds)
  const byCategory: Record<MapPackCategory, number> = { loot: 0, rare: 0, quest: 0, ground: 0 }
  for (const l of fit.kept) byCategory[l.category] += 1
  const labels = mergeSpots(fit.kept.filter((l) => categories[l.category]))
  return { labels, byCategory, alreadyOnMap: fit.alreadyOnMap, offMap: fit.offMap }
}

const coord = (n: number): string => zeroless(n).toFixed(4)

/** One `P` record, spaced the way the game's own default maps write them. */
export function pointLine(l: PackLabel): string {
  const s = PACK_STYLE[l.category]
  return `P ${coord(l.x)}, ${coord(l.y)}, ${coord(l.z)},  ${String(s.r)}, ${String(s.g)}, ${String(s.b)},  ${String(s.size)},  ${l.text}`
}

/**
 * A whole layer file. CRLF like every shipped map. There is no header: the format has no comment
 * syntax (map-viewer.md section 2), so the credit lives in the manifest and on the card instead.
 */
export function packFileText(labels: readonly PackLabel[]): string {
  return labels.map(pointLine).join('\r\n') + '\r\n'
}

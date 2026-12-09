// THE ROSTER'S PROGRESSION SECTIONING (Rulers of Kunark, 2026-12-09) — the pure half of the
// default "by category" view, split out of BossView so the order can be pinned by a node test.
//
// TWO LEVELS. An ERA heading (Classic, Kunark) over the progression CATEGORIES inside it (Open
// World, Plane of Fear, ...). Eras run in release order and categories in EQL progression order,
// so the board still reads top to bottom as the order a guild meets these targets: the classic
// planes, then Kunark's open-world dragons, Karnor's, Chardok, Sebilis and Veeshan's Peak.
//
// Only released eras reach this file (shared/raidRoster.ts drops the rest at the data boundary),
// so there is no "not yet released" section to draw: Velious targets are simply not targets yet.
//
// RELATIVE value imports: unit-tested under node/tsx, which has no `@shared` alias.

import { ERA_LABEL, ERA_ORDER, type Era } from '../../../../shared/planner/era'
import type { TargetStatus } from './bossStatus'

/** EQL raid progression order, classic then Kunark. An unlisted category sorts after its era's. */
export const CATEGORY_ORDER: readonly string[] = [
  'Open World',
  'Plane of Fear',
  'Plane of Hate',
  'Plane of Sky',
  'Kunark Open World',
  "Karnor's Castle",
  'Chardok',
  'Sebilis',
  "Veeshan's Peak"
]

/** One category's cards. */
export interface CategoryGroup {
  category: string
  list: TargetStatus[]
}

/** One era's heading and the categories under it. */
export interface EraGroup {
  era: Era
  label: string
  categories: CategoryGroup[]
}

function categoryRank(category: string): number {
  const i = CATEGORY_ORDER.indexOf(category)
  return i < 0 ? CATEGORY_ORDER.length : i
}

/**
 * Section `list` by era, then by category. Card order inside a category is the input's (the
 * scraper's curated order). A target with no `era` is classic, as in shared/raidRoster.ts.
 */
export function sectionByEra(list: TargetStatus[]): EraGroup[] {
  const byEra = new Map<Era, Map<string, TargetStatus[]>>()
  for (const s of list) {
    const era = s.target.era ?? 'classic'
    const cats = byEra.get(era) ?? new Map<string, TargetStatus[]>()
    byEra.set(era, cats)
    const arr = cats.get(s.target.category) ?? []
    arr.push(s)
    cats.set(s.target.category, arr)
  }
  return ERA_ORDER.flatMap((era) => {
    const cats = byEra.get(era)
    if (!cats) return []
    const categories = [...cats.entries()]
      .map(([category, l]) => ({ category, list: l }))
      // Array.prototype.sort is stable, so unlisted categories keep their first-seen order.
      .sort((a, b) => categoryRank(a.category) - categoryRank(b.category))
    return [{ era, label: ERA_LABEL[era], categories }]
  })
}

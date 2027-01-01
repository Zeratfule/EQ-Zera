// itemSideDrops.ts - A MOB'S DROPS AS THE ITEM PAGES STATE THEM.
//
// The wiki says "X drops Y" in two places: the mob page's loot fields and the item page's
// `|dropsfrom`. Since December 2026 it is thinning the first in favour of the second (Dread's page
// went from 18 drops to 2 while 15 of them still name Dread on their own pages), and it draws its own
// tables from both. So the catalog reads both: what the mob page lists first, then the rest.
//
// Names are shared ("a ghoul" is a page per zone), so where several mobs answer to one, the item's
// zone heading picks; an item that states no matching zone is added to none of them.

import type { ItemDbEntry } from '../../src/main/itemsDb'
import { mobKey } from '../../src/shared/mobKey'
import type { MobEntry } from '../../src/shared/types'
import { zoneEntryFromAnySpelling, zoneKey } from '../../src/shared/zones'

/** A zone under any spelling the app knows: pages still say Firiona Vie for Tomar's Terrorfields. */
const zoneId = (zone: string): string => zoneEntryFromAnySpelling(zone)?.short ?? zoneKey(zone)

/** The mobs one `dropsfrom` line names. */
function named(mobs: readonly MobEntry[] | undefined, zone: string | undefined): readonly MobEntry[] {
  if (!mobs || mobs.length === 1) return mobs ?? []
  if (!zone) return []
  const want = zoneId(zone)
  return mobs.filter((m) => m.zones?.some((z) => zoneId(z) === want))
}

export function withItemSideDrops(mobs: readonly MobEntry[], items: Readonly<Record<string, ItemDbEntry>>): MobEntry[] {
  const byName = new Map<string, MobEntry[]>()
  for (const m of mobs) byName.set(mobKey(m.name), [...(byName.get(mobKey(m.name)) ?? []), m])
  const more = new Map<MobEntry, Set<string>>()
  for (const item of Object.values(items)) {
    for (const source of item.dropsFrom ?? []) {
      for (const mob of named(byName.get(mobKey(source.mob)), source.zone)) {
        more.set(mob, (more.get(mob) ?? new Set<string>()).add(item.page))
      }
    }
  }
  return mobs.map((m) => {
    const have = new Set((m.drops ?? []).map((d) => d.toLowerCase()))
    const extra = [...(more.get(m) ?? [])].filter((page) => !have.has(page.toLowerCase()))
    return extra.length === 0 ? m : { ...m, drops: [...(m.drops ?? []), ...extra] }
  })
}

// wikiDataExtract.ts - THE WIKI'S DAILY DATA FILE, CUT DOWN TO WHAT THIS BUILD DOES NOT ALREADY SHIP.
//
// Pure, so the tests drive it on a few hand-written rows and the worker (wikiDataWorker.ts) on the
// real thing: 157 MB of JSON whose useful remainder here is a few hundred kilobytes. Kept are the
// items and mobs the shipped corpus has no entry for, plus every RAID mob: the shipped pages for
// those are largely classic EverQuest's, and the wiki's raid pages are EQ Legends' own.
//
// The file states an item's sources on the item (`dropSources`), so a mob's drop table is that read
// the other way round, plus the spells its own page lists. Nothing is inferred: a level of 0 and an
// empty zone are the file's way of saying the page does not state one, and become absent here.

import { parseStatsBlock } from '../shared/itemStats'
import { mobKey } from '../shared/mobKey'
import type { ItemKnowledge, MobKnowledge } from '../shared/types'
import { cleanSummary } from './itemLookupParse'
import { itemKey } from './itemsDb'

/** Bump when the shape or the rules below change: a stored extract from another rule set is rebuilt. */
export const EXTRACT_VERSION = 1

export type WikiItem = Omit<ItemKnowledge, 'cached' | 'name'>
export type WikiMob = Pick<MobKnowledge, 'page' | 'levelText' | 'zone' | 'dropsWiki'> & {
  /** Every page under this name is a raid instance's, so it outranks the shipped catalog's. */
  raid?: boolean
}

export interface WikiExtract {
  items: Record<string, WikiItem>
  mobs: Record<string, WikiMob>
}

/** The fields read off the file. Everything is optional because the file is somebody else's. */
interface RawItem {
  name?: string
  wikiTitle?: string
  era?: string
  displayLines?: string[]
  dropSources?: { zone?: string; name?: string }[]
  iconId?: number
  notes?: string
}
interface RawNpc {
  name?: string
  wikiTitle?: string
  zone?: string
  levelMin?: number
  levelMax?: number
  raidInstance?: boolean
  spellLoot?: string[]
}
export interface RawWikiData {
  items?: RawItem[]
  npcs?: RawNpc[]
}

function wikiItem(raw: RawItem): WikiItem {
  const statsBlock = (raw.displayLines ?? []).join('\n')
  const dropsFrom = (raw.dropSources ?? []).flatMap((d) =>
    d.name ? [{ mob: d.name, ...(d.zone ? { zone: d.zone } : {}) }] : []
  )
  return {
    page: raw.wikiTitle,
    lore: /\blore (?:item|equipped)\b/i.test(statsBlock),
    quest: /\bquest\b/i.test(raw.displayLines?.[0] ?? ''),
    questUses: [],
    dropsFrom: dropsFrom.length > 0 ? dropsFrom : undefined,
    eraTag: raw.era,
    summary: raw.notes ? cleanSummary(raw.notes) : undefined,
    statsBlock: statsBlock || undefined,
    stats: statsBlock ? parseStatsBlock(statsBlock) : undefined,
    iconId: raw.iconId
  }
}

/** mob key -> every item the file says it drops, in file order. */
function dropsByMob(items: readonly RawItem[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const item of items) {
    for (const source of item.dropSources ?? []) {
      if (!item.name || !source.name) continue
      const key = mobKey(source.name)
      const drops = out.get(key) ?? new Set<string>()
      out.set(key, drops.add(item.name))
    }
  }
  return out
}

function pagesByMob(npcs: readonly RawNpc[]): Map<string, RawNpc[]> {
  const out = new Map<string, RawNpc[]>()
  for (const npc of npcs) {
    if (npc.name) out.set(mobKey(npc.name), [...(out.get(mobKey(npc.name)) ?? []), npc])
  }
  return out
}

/** Every page sharing one name, as the one mob the app knows by that name. */
function wikiMob(pages: readonly RawNpc[], drops: ReadonlySet<string>): WikiMob {
  const levels = pages.flatMap((p) => [p.levelMin ?? 0, p.levelMax ?? 0]).filter((n) => n > 0)
  const [low, high] = [Math.min(...levels), Math.max(...levels)]
  const zones = [...new Set(pages.flatMap((p) => (p.zone ? [p.zone] : [])))]
  const items = new Set([...drops, ...pages.flatMap((p) => p.spellLoot ?? [])])
  return {
    page: pages[0].wikiTitle,
    levelText: levels.length === 0 ? undefined : low === high ? String(low) : `${String(low)}-${String(high)}`,
    zone: zones.length > 0 ? zones.join(', ') : undefined,
    dropsWiki: items.size > 0 ? [...items].map((item) => ({ item })) : undefined,
    raid: pages.every((p) => p.raidInstance === true) || undefined
  }
}

export function extractWikiData(
  raw: RawWikiData,
  shipped: { items: ReadonlySet<string>; mobs: ReadonlySet<string> }
): WikiExtract {
  const rawItems = raw.items ?? []
  const items: Record<string, WikiItem> = {}
  for (const item of rawItems) {
    const key = item.name ? itemKey(item.name) : ''
    if (key && !shipped.items.has(key)) items[key] ??= wikiItem(item)
  }
  const pages = pagesByMob(raw.npcs ?? [])
  const drops = dropsByMob(rawItems)
  const mobs: Record<string, WikiMob> = {}
  for (const [key, list] of pages) {
    const mob = wikiMob(list, drops.get(key) ?? new Set())
    if (mob.raid || !shipped.mobs.has(key)) mobs[key] = mob
  }
  return { items, mobs }
}

/**
 * What the extract knows of `names` as one page: one mob, or every mob of one raid fight. A raid
 * target prefers the page the wiki files as "<name> (Raid)", which exists where a normal zone has a
 * different creature of the same name.
 */
export function pickWikiMob(data: WikiExtract, names: readonly string[], raidTarget: boolean): WikiMob | null {
  const found = names.flatMap((name) => {
    const key = mobKey(name)
    const mob = (raidTarget ? data.mobs[`${key} (raid)`] : undefined) ?? data.mobs[key]
    return mob ? [mob] : []
  })
  if (found.length <= 1) return found[0] ?? null
  const drops = new Map(found.flatMap((m) => m.dropsWiki ?? []).map((d) => [d.item, d]))
  return {
    page: found[0].page,
    zone: found[0].zone,
    dropsWiki: drops.size > 0 ? [...drops.values()] : undefined,
    raid: found.every((m) => m.raid) || undefined
  }
}

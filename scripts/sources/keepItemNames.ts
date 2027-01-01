// keepItemNames.ts - THE NAMES A LOG, A BAG EXPORT OR A WISHLIST ALREADY HOLDS STAY ADDRESSABLE.
//
// On 2027-01-01 the wiki had set `|itemname` to the page title on nearly every item page and renamed
// 164 of them, so 164 names the app used to answer for answered nothing: `Carved Elm Recurve Bow`, the
// one name the game prints for three pages titled `... (Silk)`, `(Hemp)` and `(Linen)`, among them.
//
// Read against the COMMITTED items.json, two facts survive a scrape that no longer states them:
//   1. THE GAME NAME of a page titled `<name> (<which one>)`. Only a name the wiki once stated counts:
//      `Words of Refuge (Azia)` is a whole name and never had another.
//   2. AN OLD KEY whose page is still here, or was renamed to one that is (`redirects`). It answers
//      with today's record, and only where no other item answers to it.

import { itemKey, type ItemDbEntry } from '../../src/main/itemsDb'

type Items = Readonly<Record<string, ItemDbEntry>>

/** Today's pages by title, exact and lowercased. */
interface Pages {
  exact: ReadonlyMap<string, ItemDbEntry>
  folded: ReadonlyMap<string, ItemDbEntry>
}

const byPage = (items: Items): Map<string, ItemDbEntry> => new Map(Object.values(items).map((e) => [e.page, e]))

/**
 * A page titled for which one it is, given back the name the game prints. Not when the wiki has since
 * given that name a page of its own (`split`): Essence of Gukta is the GM item now, not the potion.
 */
function withGameName(entry: ItemDbEntry, before: ItemDbEntry | undefined, split: (name: string) => boolean): ItemDbEntry {
  const name = before?.name
  if (entry.name !== undefined || name === undefined || !entry.page.startsWith(`${name} (`) || split(name)) return entry
  return { ...entry, name }
}

/** The scrape's records, each with its game name, filed under that name too. */
function named(items: Items, before: ReadonlyMap<string, ItemDbEntry>): Map<string, ItemDbEntry> {
  const out = new Map<string, ItemDbEntry>()
  // A record already carrying a former name is an earlier run's; it is made again below.
  const scraped = Object.entries(items).filter(([, e]) => e.formerName === undefined)
  const titles = new Set(scraped.map(([, e]) => e.page))
  const split = (name: string): boolean => titles.has(name) && !before.has(name)
  for (const [key, entry] of scraped) out.set(key, withGameName(entry, before.get(entry.page), split))
  for (const entry of [...out.values()]) {
    const key = itemKey(entry.name ?? entry.page)
    const held = out.get(key)
    // Several pages of one name: the record that says the most, as the scrape itself decides.
    const shared = held?.name === entry.name && JSON.stringify(entry).length > JSON.stringify(held).length
    if (held === undefined || shared) out.set(key, entry)
  }
  return out
}

/** The page a committed record is on now: its own, or the one it was renamed to. */
function presentPage(old: ItemDbEntry, now: Pages, redirects: Readonly<Record<string, string>>): ItemDbEntry | undefined {
  return now.exact.get(old.page) ?? now.folded.get((redirects[old.page.toLowerCase()] ?? '').toLowerCase())
}

export function keepItemNames(items: Items, committed: Items, redirects: Readonly<Record<string, string>>): Record<string, ItemDbEntry> {
  const out = named(items, byPage(committed))
  const exact = new Map([...out.values()].map((e) => [e.page, e]))
  const now: Pages = { exact, folded: new Map([...exact].map(([page, e]) => [page.toLowerCase(), e])) }
  for (const [key, old] of Object.entries(committed)) {
    if (out.has(key)) continue
    const entry = presentPage(old, now, redirects)
    if (entry) out.set(key, { ...entry, formerName: [old.page, old.name, old.formerName].find((n) => n !== undefined && itemKey(n) === key) ?? key })
  }
  return Object.fromEntries([...out].sort(([a], [b]) => a.localeCompare(b)))
}

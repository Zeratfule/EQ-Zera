/**
 * HAND-BUILT MOB PROFILES: mobs the game has but the wiki has no page for.
 *
 * The Mobs tab, the maps, Zone Loot and item sources all read the scraped catalog (mobs.json),
 * and the scraper only finds mobs that have a page of their own. A mob that only appears in an
 * item page's "drops from" list is therefore invisible everywhere, even after you kill it.
 *
 * `scripts/scrape-mobs.ts` appends these rows to mobs.json on every run, and drops one as soon
 * as the wiki grows a real page under the same name (the scraped row is better informed). Run
 * `npm run scrape:mobs -- --reparse` after editing this file to rebuild mobs.json offline.
 *
 * RULES, the same honesty law as the scraped rows: every field must come from a wiki page listed
 * in `docPages`, quoted in the comment above the row. Never a guessed level or location: leave
 * the field out. `page` is the mob's own name (there is no page; the mob page links `docPages`).
 */
import type { MobEntry } from '../../src/shared/mobTypes'

export const CURATED_MOBS: readonly MobEntry[] = [
  // Discord #bug-reports, Kremmel, 2026-12-21: killed in Howling Stones, Guise of the Hunter
  // looted off him, missing from the Mobs tab. Wiki state that day:
  //   Guise of the Hunter      |dropsfrom = [[Howling Stones]] * [[Investigator Zeroszh]]
  //   Boots of Concentration   |dropsfrom = [[Howling Stones]] * [[Investigator Zeroszh]]
  //   Investigator Zeroszh     page does not exist; a full-text search finds only the two above.
  // No page states his level or a location, so neither is given.
  {
    page: 'Investigator Zeroszh',
    name: 'Investigator Zeroszh',
    zones: ['Howling Stones'],
    drops: ['Boots of Concentration', 'Guise of the Hunter'],
    docPages: ['Guise of the Hunter', 'Boots of Concentration']
  }
]

/**
 * The catalog with the hand-built rows merged in, sorted by page like the scrape. A curated row
 * whose name the wiki now has a page for (case-insensitive) is dropped and reported, so the
 * scraped row wins and the stale one can be deleted from this file.
 */
export function withCuratedMobs(
  scraped: readonly MobEntry[],
  curated: readonly MobEntry[] = CURATED_MOBS
): { mobs: MobEntry[]; superseded: string[] } {
  const key = (s: string): string => s.trim().toLowerCase()
  // A row carrying docPages is a curated row from an earlier merge, never a wiki page.
  const mobs = scraped.filter((m) => !m.docPages?.length)
  const known = new Set<string>()
  for (const m of mobs) {
    known.add(key(m.page))
    known.add(key(m.name))
  }
  const superseded: string[] = []
  for (const c of curated) {
    if (known.has(key(c.name)) || known.has(key(c.page))) superseded.push(c.name)
    else mobs.push({ ...c })
  }
  mobs.sort((a, b) => a.page.localeCompare(b.page))
  return { mobs, superseded }
}

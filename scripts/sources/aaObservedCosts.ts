/**
 * AA rank costs the wiki leaves as `?`, read from the game's own purchase lines
 * (`You have improved Combat Agility 7 at a cost of 14 ability points.`) in logs of the
 * 2026-12-08 client and later, or from `/alternateadv list` (`Cost per Level: 9`) where the AA had
 * only its top rank left to buy, so the cost can belong to no other rank. The wiki wins wherever it states a cost: these fill nulls only, and
 * gen-aa-catalog prints the ones the wiki has caught up with so they can be deleted here.
 *
 * Checked 2026-12-27 against revision 224351: every purchase line whose rank the wiki prices (377
 * distinct ranks) agreed with it, toggle AAs aside (they log two ranks per rank bought, see
 * shared/aaPlanner.ts loggedRank), so the two sources describe the same game.
 *
 * Keyed by the catalog name, then rank (1-based).
 */
import type { AaCatalogEntry } from '../../src/shared/aaCatalog'

export const OBSERVED_COSTS: Readonly<Record<string, Readonly<Record<number, number>>>> = {
  'Burst of Power': { 7: 17 },
  'Circular Breathing': { 7: 8, 8: 9 },
  'Combat Agility': { 7: 14 },
  'Combat Fury': { 6: 9 },
  'Energetic Attunement': { 2: 5, 3: 5, 4: 5 },
  'Finishing Blow': { 5: 10, 6: 12 },
  'Fleet of Foot': { 2: 4 },
  'Fury of Magic': { 6: 9 },
  'Healing Adept': { 6: 12 },
  'Healing Gift': { 5: 10 },
  'Improved Divine Intervention': { 2: 4, 3: 6 },
  'Innate Eminence': { 8: 3, 9: 3, 10: 3 },
  'Innate Enlightenment': { 2: 5 },
  'Innate Spell Resistance': { 7: 2, 8: 2, 9: 2, 11: 2 },
  'Poison Injection': { 1: 0, 4: 0 },
  Rampage: { 4: 5 },
  Strikethrough: { 3: 4 },
  'Unbound Boon': { 4: 0 }
}

/** Fill the unknown costs in place; returns the rows that filled nothing (`Name rank`). */
export function fillObservedCosts(entries: AaCatalogEntry[], observed = OBSERVED_COSTS): string[] {
  const byName = new Map(entries.map((e) => [e.name, e]))
  const unused: string[] = []
  for (const [name, ranks] of Object.entries(observed)) {
    const costs = byName.get(name)?.costs ?? []
    for (const [rank, cost] of Object.entries(ranks)) {
      const i = Number(rank) - 1
      if (costs[i] === null) costs[i] = cost
      else unused.push(`${name} ${rank}`)
    }
  }
  return unused
}

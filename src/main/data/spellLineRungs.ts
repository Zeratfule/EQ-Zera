// WHICH MEMBERS OF A RESEARCH LINE ARE RUNGS (the Summon Companion report, v1.31.0).
//
// A player reported that the shaman's Summon Companion "Replaces Vigilant Spirit". It does not:
// Summon Companion's one effect is `Call Pet` - it teleports the pet you already have to your side
// and summons nothing. The shaman research file had filed it inside the wolf-pet line (with a note
// saying "NOT a tier"), and the generator's level sort then put it between Vigilant Spirit@37 and
// Guardian Spirit@41, so BOTH neighbours read wrong: it "replaced" Vigilant Spirit, and Guardian
// Spirit "replaced" it.
//
// THE RULE, READ OFF WHAT EACH SPELL DOES rather than off a name or a free-prose note: a line whose
// resolvable members are MOSTLY pet summons (`summonPet` in spellEffectClass.ts, the wiki's own
// `Summon Pet:` effect lines) is a PET LADDER, and a pet ladder's rungs are pet summons - only one
// pet exists at a time, so each summon retires the last, and a spell that summons no pet retires
// nothing. Anything else filed in such a line is an outsider and leaves the ladder.
//
// WHAT IT DOES NOT TOUCH. A member the catalog cannot resolve is kept: the rule removes only what
// it can SEE is wrong. A line that is mostly something else is not a pet ladder, so the cleric
// hammer line (three summoned hammers, then the Unswerving Hammer pet) is left exactly as filed.
// Pure: no JSON import, the caller hands in the catalog lookup, so the generator and the test read
// the same function.

import type { SpellEntry } from '../../shared/types'
import { spellEffectClasses } from './spellEffectClass'

/** Resolve a member name to its catalog row, or undefined when the catalog does not carry it. */
export type SpellCatalogLookup = (name: string) => SpellEntry | undefined

function summonsPet(entry: SpellEntry): boolean {
  return spellEffectClasses(entry).includes('summonPet')
}

/** True when a strict majority of the members the catalog resolves summon a pet. */
export function isPetLadder(names: readonly string[], lookup: SpellCatalogLookup): boolean {
  let resolved = 0
  let pets = 0
  for (const n of names) {
    const entry = lookup(n)
    if (entry === undefined) continue
    resolved++
    if (summonsPet(entry)) pets++
  }
  return resolved > 0 && pets * 2 > resolved
}

/** The members of a pet ladder that summon no pet (empty when the line is not a pet ladder). */
export function petLadderOutsiders(names: readonly string[], lookup: SpellCatalogLookup): string[] {
  if (!isPetLadder(names, lookup)) return []
  return names.filter((n) => {
    const entry = lookup(n)
    return entry !== undefined && !summonsPet(entry)
  })
}

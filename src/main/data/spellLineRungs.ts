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

// ── SIDE-EFFECT SPELLS ARE NEVER RUNGS ──────────────────────────────────────────────────────────
//
// The same sweep found two more lines carrying a spell nobody casts. The ranger Call line files
// the proc HITS (`Call of Sky Strike`, `Call of Fire Strike`) beside the buffs that fire them, so
// Call of Fire read "replaces Call of Sky Strike"; the shadow knight ATK-debuff line files the
// caster-side RECOURSE `siphon strength recourse`, so it "replaced Shroud of Hate". Neither is a
// spell a player memorizes, so neither can replace or be replaced.
//
// TWO SHAPES, both read off the catalog rather than a hand list:
//   PROC PAYLOAD  another member of the same line adds it as a proc. The wiki writes that as an
//                 effect line, `Add Proc: Call Of Fire Strike`; when the target is left blank
//                 (`Add Melee Proc:`, Call of Sky) the payload is the buff's own name plus
//                 ` Strike`, the naming every proc row in the catalog follows ("This is a proc
//                 from the Spirit of Inferno spell" is `Spirit of Inferno Strike`). The payload must
//                 also carry no cast time, the catalog's mark of a spell that is triggered rather
//                 than cast, so a real nuke that happens to share a name is never taken for one.
//   RECOURSE      the name ends in `Recourse`: EQ's name for the caster-side half of a spell, never
//                 a spell of its own. No player-castable spell in the catalog is named that way.

const ADD_PROC = /^add (?:melee )?proc:\s*(.*)$/i

function foldName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** The spells this entry adds as a proc, as folded names (a blank target reads as `<name> Strike`). */
function procTargets(entry: SpellEntry): string[] {
  const out: string[] = []
  for (const line of entry.effects ?? []) {
    const m = ADD_PROC.exec(line.trim())
    if (m === null) continue
    const named = m[1].replace(/\[.*$/, '').trim()
    out.push(foldName(named.length > 0 ? named : `${entry.name} Strike`))
  }
  return out
}

/** True for a recourse component: the caster-side half of another spell, named `<x> Recourse`. */
export function isRecourseName(name: string): boolean {
  return /\srecourse$/i.test(name.trim())
}

/**
 * The members of a line that are another spell's side effect: a proc payload one of the line's own
 * members adds, or a recourse component. A member the catalog cannot resolve is judged by name only
 * (the recourse rule), never by the proc rule, which needs the row.
 */
export function sideEffectMembers(names: readonly string[], lookup: SpellCatalogLookup): string[] {
  const procs = new Set<string>()
  for (const n of names) {
    const entry = lookup(n)
    if (entry !== undefined) for (const t of procTargets(entry)) procs.add(t)
  }
  return names.filter((n) => {
    if (isRecourseName(n)) return true
    const entry = lookup(n)
    return entry !== undefined && entry.castTimeMs === undefined && procs.has(foldName(n))
  })
}

/** The members of a pet ladder that summon no pet (empty when the line is not a pet ladder). */
export function petLadderOutsiders(names: readonly string[], lookup: SpellCatalogLookup): string[] {
  if (!isPetLadder(names, lookup)) return []
  return names.filter((n) => {
    const entry = lookup(n)
    return entry !== undefined && !summonsPet(entry)
  })
}

// aaPotencyText.ts — the words on an AA row's potency line, and which rank the plan reaches. PURE so
// tests/aaPotency.test.mts pins the exact sentences; AaPotency.tsx only lays them out.
//
// THE HELD SIDE says the rank you hold and what it gives. Three cases need care:
//   - nothing held → "None held", or what rank 1 gives when there is no plan to read instead;
//   - a rank 1 the wiki calls auto-granted (Symphonic Aura) → "Rank 1 (free, auto-granted)"
//     even before the log has seen it, because "None held" would be wrong;
//   - a held rank PAST the catalog's ranks (the log can show Banestrike 4 on a 3-rank row) → said
//     plainly, with that rank's value when an override lists it, else the highest known rank's.
// THE PLAN SIDE repeats only the values when the held side already named them.

import { rankCost, type AaCatalogEntry } from './aaCatalog'
import { effectTextAt, effectValueAt, type AaPotency } from './aaPotency'

/** The rank the plan reaches, only when it is above the rank held (capped at the class cap). */
export function plannedRank(plannable: boolean, target: number, held: number, cap: number): number | null {
  const planned = Math.min(Math.max(target, held), cap)
  return plannable && planned > held ? planned : null
}

export interface PotencyLineText {
  held: string
  /** null when there is no plan above the held rank */
  plan: string | null
}

function allText(p: AaPotency, rank: number): string {
  return p.effects.map((e) => effectTextAt(e, rank)).join(', ')
}

function valuesOnly(p: AaPotency, rank: number): string {
  return p.effects.map((e) => effectValueAt(e, rank)).join(', ')
}

/**
 * Rank 1 costs nothing AND the wiki says it is auto-granted (Symphonic Aura). A cost of 0 alone
 * is not enough: Lay on Hands and the Unbound line are free but level-gated grants, and until
 * the log sees one, claiming it is held would be a guess.
 */
export function freeFirstRank(entry: AaCatalogEntry): boolean {
  return entry.granted === undefined && rankCost(entry, 1) === 0 && /\bRank 1 is auto-granted\b/i.test(entry.description)
}

function heldSide(entry: AaCatalogEntry, p: AaPotency, held: number): string {
  if (held > entry.maxRank) {
    const head = `Rank ${String(held)} (beyond the listed ranks)`
    if (held <= p.ranks) return `${head}: ${allText(p, held)}`
    return `${head}; rank ${String(p.ranks)}, the highest known: ${allText(p, p.ranks)}`
  }
  return `Rank ${String(held)}: ${allText(p, held)}`
}

/** The line's two halves for an AA held at `held` (0 = none) and planned to `plan`. */
export function potencyLineText(entry: AaCatalogEntry, p: AaPotency, held: number, plan: number | null): PotencyLineText {
  const free = held === 0 && freeFirstRank(entry)
  const base = free ? 1 : held
  let heldText: string
  if (free) heldText = `Rank 1 (free, auto-granted): ${allText(p, 1)}`
  else if (held > 0) heldText = heldSide(entry, p, held)
  else heldText = plan === null ? `None held. Rank 1: ${allText(p, 1)}` : 'None held'
  if (plan === null || plan <= base) return { held: heldText, plan: null }
  const named = base > 0 && p.kind !== 'rankText'
  return { held: heldText, plan: `Rank ${String(plan)}: ${named ? valuesOnly(p, plan) : allText(p, plan)}` }
}

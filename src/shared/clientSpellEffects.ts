// clientSpellEffects.ts — one row of the game's own `spells_us.txt`, decoded into plain English
// effect lines (owner, 2026-12-01). The FALLBACK behind an item effect whose wiki spell page is
// missing or states no effects (`NYF`): Torrid Corruptor's Oathbreaker's Curse and Unrighteous Bash
// are both Legends-only spells no wiki page describes, and both are fully stated in the client file.
//
// THE SLOT LAYOUT is `slot | SPA | base | limit | calc | max`, the order `main/resist/spellsUsParse.ts`
// MEASURED (Tashani `2|50|-10|0|101|23` is -10, base + level/2, capped at 23). The SPA meanings live
// in `clientSpellSpa.ts`; an id it does not list prints as `Effect <id> (unknown)` with its numbers.
//
// The player's own copy of the file is read at runtime and nothing derived from it is committed;
// tests use hand-copied fixture rows.

import { clientDurationTicks } from './spellMetrics'
import { isBlankSlot, levelGrowth, SPA_MEANINGS, type ClientEffectSlot, type SpellNames } from './clientSpellSpa'

export type { ClientEffectSlot, SpellNames } from './clientSpellSpa'

/** The fields of one client row the card decodes. */
export interface ClientSpellRow {
  id: number
  name: string
  slots: ClientEffectSlot[]
  /** buff duration formula (field 11) and its value (field 12); formula 0 = no duration */
  durationFormula: number
  duration: number
  /** the recourse spell id (realigned field 81), when the row names one */
  recourseId?: number
}

/** What main answers for one effect name: the row it decoded and the lines. */
export interface ClientSpellEffects {
  id: number
  name: string
  lines: string[]
}

/** The level the card states durations at: the player level cap (shared/resistFormula.ts). */
export const CLIENT_EFFECT_LEVEL = 50

/** Parse the `$`-separated slot field. Malformed chunks are skipped, never half-read. */
export function parseClientSlots(field: string | undefined): ClientEffectSlot[] {
  const out: ClientEffectSlot[] = []
  for (const chunk of (field ?? '').trim().split('$')) {
    const p = chunk.split('|').map(Number)
    if (p.length < 6 || p.some((n) => !Number.isFinite(n))) continue
    out.push({ slot: p[0], spa: p[1], base: p[2], limit: p[3], calc: p[4], max: p[5] })
  }
  return out
}

/**
 * How the number grows with level, in words, or '' for a fixed number. The cap is printed only
 * when the number grows: on a fixed slot (calc 0/100) `max` restates the base or means nothing.
 */
function scaling(s: ClientEffectSlot): string {
  const grow = levelGrowth(s.calc)
  if (grow === '') return ''
  return s.max > 0 ? `${grow}, up to ${String(s.max)}` : grow
}

/**
 * Formulas whose tick count this card states. `shared/spellMetrics.ts`'s table disagrees with
 * EQEmu's `CalcBuffDuration_formula` (zone/spells.cpp) on 4 (fixed 50), 5 (fixed 2), 6 (level/2 + 2)
 * and 15 (10 x (level + 10)), so the card states no duration for those rather than a wrong one.
 */
const DURATION_UNVERIFIED: ReadonlySet<number> = new Set([4, 5, 6, 15])

function slotLine(s: ClientEffectSlot, hasDuration: boolean, names: SpellNames): string {
  const m = SPA_MEANINGS[s.spa] as (typeof SPA_MEANINGS)[number] | undefined
  if (m === undefined) {
    return `Effect ${String(s.spa)} (unknown): ${[s.base, s.limit, s.calc, s.max].map(String).join(', ')}`
  }
  if (m.kind === 'flag') return m.text
  if (m.kind === 'custom') return m.text(s, names)
  const verb = s.base < 0 ? 'Decrease' : 'Increase'
  const grow = scaling(s)
  const tick = m.perTick === true && hasDuration ? ' per tick' : ''
  return `${verb} ${m.label} by ${String(Math.abs(s.base))}${m.unit ?? ''}${tick}${grow ? ` (${grow})` : ''}`
}

/** `Duration: 54s at level 50`, or null for an instant spell or an unread formula. */
function durationLine(row: ClientSpellRow): string | null {
  if (row.durationFormula === 0) return null
  // Formula 50 is the game's "permanent" buff (worn effects, auras).
  if (row.durationFormula === 50) return 'Duration: permanent'
  if (DURATION_UNVERIFIED.has(row.durationFormula)) return null
  const ticks = clientDurationTicks({ formula: row.durationFormula, value: row.duration }, CLIENT_EFFECT_LEVEL)
  if (ticks === null) return null
  return `Duration: ${String(ticks * 6)}s at level ${String(CLIENT_EFFECT_LEVEL)}`
}

/**
 * The row as plain lines: one per non-blank slot in file order, then the duration, then the
 * recourse spell by name. `names` resolves the spell ids the row references (procs, recourse);
 * an id it does not know prints as `spell #<id>`.
 */
export function describeClientSpell(row: ClientSpellRow, names: SpellNames = {}): string[] {
  const hasDuration = row.durationFormula !== 0
  const lines = row.slots.filter((s) => !isBlankSlot(s)).map((s) => slotLine(s, hasDuration, names))
  const duration = durationLine(row)
  if (duration !== null) lines.push(duration)
  if (row.recourseId !== undefined) lines.push(`Recourse: ${names[row.recourseId] ?? `spell #${String(row.recourseId)}`}`)
  return lines
}

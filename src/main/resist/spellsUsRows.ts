// spellsUsRows.ts — pick WHOLE rows out of `spells_us.txt` by name, for the item-effect card's
// "From the game's spell file" fallback (owner, 2026-12-01).
//
// The resist table (`spellsUsParse.ts`) keeps a few facts for every one of the file's ~74k rows and
// is cached to disk; this keeps EVERY effect slot, but only for the names asked for (the item
// effects), so nothing about the cache or its size changes. Pure over a string, like the parser,
// and it reads rows through the same `realign`, so a layout the parser has not measured is skipped
// here too.
//
// FIELD 81 IS THE RECOURSE LINK (realigned), measured on the owner's install (2026-12-01):
// Oathbreaker's Curse (74043) reads 74044 there on the 190-field layout's raw field 82, and 74044
// is "Oathbreaker's Curse Recourse". Field 0/1/11/12/172 are the parser's map.

import { parseClientSlots, type ClientSpellRow } from '../../shared/clientSpellEffects'
import { referencedSpellId } from '../../shared/clientSpellSpa'
import { realign } from './spellsUsParse'

const F_ID = 0
const F_NAME = 1
const F_DURATION_FORMULA = 11
const F_DURATION = 12
const F_RECOURSE = 81
const F_SLOTS = 172

/** The rows found, keyed by lower-cased name, and the names of every spell they reference. */
export interface ClientRowsResult {
  rows: Record<string, ClientSpellRow>
  names: Record<number, string>
}

function rowOf(f: readonly string[]): ClientSpellRow {
  const recourse = Number(f[F_RECOURSE]) || 0
  return {
    id: Number(f[F_ID]),
    name: f[F_NAME],
    slots: parseClientSlots(f[F_SLOTS]),
    durationFormula: Number(f[F_DURATION_FORMULA]) || 0,
    duration: Number(f[F_DURATION]) || 0,
    ...(recourse > 0 ? { recourseId: recourse } : {})
  }
}

/** Every spell id a row points at: its procs and its recourse. */
function refsOf(row: ClientSpellRow): number[] {
  const ids = row.slots.map(referencedSpellId).filter((n): n is number => n !== undefined && n > 0)
  return row.recourseId !== undefined ? [...ids, row.recourseId] : ids
}

/**
 * The rows whose lower-cased name is in `wanted` (first row of a name wins), plus the id → name
 * map for the spells they reference. One pass over the file.
 */
export function clientRowsFor(text: string, wanted: ReadonlySet<string>): ClientRowsResult {
  const rows: Record<string, ClientSpellRow> = {}
  const allNames = new Map<number, string>()
  for (const line of text.split('\n')) {
    if (!line) continue
    const f = realign(line.replace(/\r$/, '').split('^'))
    if (f === null) continue
    const id = Number(f[F_ID])
    const name = f[F_NAME]
    if (!name || !Number.isFinite(id)) continue
    allNames.set(id, name)
    const key = name.trim().toLowerCase()
    if (wanted.has(key) && !(key in rows)) rows[key] = rowOf(f)
  }
  const names: Record<number, string> = {}
  for (const row of Object.values(rows)) {
    for (const id of refsOf(row)) {
      const n = allNames.get(id)
      if (n !== undefined) names[id] = n
    }
  }
  return { rows, names }
}

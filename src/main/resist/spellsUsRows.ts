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
import { isBlankSlot, referencedSpellId } from '../../shared/clientSpellSpa'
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
  /**
   * Names the file carries MORE THAN ONE DIFFERENT row for, which therefore get no row at all.
   * Neither the item corpus nor spells.json records a spell id, so nothing says which row an item
   * casts: in the owner's install 131 item-effect names have rows whose effects differ (Firestrike
   * 57 vs 6840, Weaken 41 vs 33026, Scourge x4). Picking one would be a guess, so the card keeps
   * "No effect description known" for these.
   */
  ambiguous: string[]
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
 * What a reader of the decoded row would see: slots, duration and the recourse by NAME (two copies
 * of one spell that differ only in which id their recourse has are the same spell to a player).
 */
function signature(row: ClientSpellRow, names: ReadonlyMap<number, string>): string {
  const recourse = row.recourseId === undefined ? '' : (names.get(row.recourseId) ?? String(row.recourseId))
  const slots = row.slots.filter((s) => !isBlankSlot(s)).map((s) => [s.spa, s.base, s.limit, s.calc, s.max].join('|')).join('$')
  return `${slots}#${String(row.durationFormula)}/${String(row.duration)}#${recourse}`
}

/** One row per name: the row when every copy of the name agrees, else null (see `ambiguous`). */
function settle(
  all: ReadonlyMap<string, ClientSpellRow[]>,
  names: ReadonlyMap<number, string>
): { rows: Record<string, ClientSpellRow>; ambiguous: string[] } {
  const rows: Record<string, ClientSpellRow> = {}
  const ambiguous: string[] = []
  for (const [key, copies] of all) {
    const sigs = new Set(copies.map((r) => signature(r, names)))
    if (sigs.size === 1) rows[key] = copies[0]
    else ambiguous.push(key)
  }
  return { rows, ambiguous }
}

/**
 * The rows whose lower-cased name is in `wanted`, plus the id → name map for the spells they
 * reference. One pass over the file. A name with several DIFFERENT rows is left out (`ambiguous`).
 */
export function clientRowsFor(text: string, wanted: ReadonlySet<string>): ClientRowsResult {
  const all = new Map<string, ClientSpellRow[]>()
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
    if (!wanted.has(key)) continue
    const copies = all.get(key) ?? []
    copies.push(rowOf(f))
    all.set(key, copies)
  }
  const { rows, ambiguous } = settle(all, allNames)
  const names: Record<number, string> = {}
  for (const row of Object.values(rows)) {
    for (const id of refsOf(row)) {
      const n = allNames.get(id)
      if (n !== undefined) names[id] = n
    }
  }
  return { rows, names, ambiguous }
}

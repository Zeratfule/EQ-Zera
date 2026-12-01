// clientSpellRows.ts — the item-effect card's "From the game's spell file" fallback, served from
// the player's own `spells_us.txt` (owner, 2026-12-01).
//
// GATED ON THE RESIST TABLE'S OWN VERDICT. `spellTable()` resolves null when the file is missing,
// is still being written, or has a row layout this build never measured (the unrecognised-format
// guard in spellTable.ts); in every one of those cases this answers null too, and the card keeps
// its honest "No description known". Only a file the table loader accepted is read here.
//
// ONE WORKER PASS PER FILE VERSION, on first need: the rows of every effect name the item corpus
// prints (a few hundred, never the whole table), read on the resist worker's `rows` job so the
// 38 MB read never runs on main's thread. Nothing is written to disk.

import { statSync } from 'node:fs'
import { describeClientSpell, type ClientSpellEffects } from '../../shared/clientSpellEffects'
import { effectSpellCandidates } from '../../shared/itemEffectInfo'
import { itemEffectNames } from '../itemLookup'
import { spellsUsPath, spellTable } from './spellTable'
import { runResistWorker } from './spellsUsMeta'
import type { ClientRowsResult } from './spellsUsRows'

let cached: { stamp: string; rows: Promise<ClientRowsResult | null> } | null = null

function stampOf(path: string): string | null {
  try {
    const st = statSync(path)
    return `${String(st.size)}-${String(Math.round(st.mtimeMs))}`
  } catch {
    return null
  }
}

/** Every spelling of every item effect name, lower-cased: what the worker keeps rows for. */
function wantedNames(): string[] {
  const out = new Set<string>()
  for (const n of itemEffectNames()) for (const c of effectSpellCandidates(n)) out.add(c.toLowerCase())
  return [...out]
}

async function loadRows(): Promise<ClientRowsResult | null> {
  if ((await spellTable()) === null) return null
  const path = spellsUsPath()
  const stamp = stampOf(path)
  if (stamp === null) return null
  if (cached?.stamp !== stamp) {
    const entry = {
      stamp,
      rows: runResistWorker({ path, job: 'rows', names: wantedNames() }).then((r) => {
        // A failed worker run is not an answer: forget it, so the next hover asks again.
        if (!r?.rows && cached === entry) cached = null
        return r?.rows ?? null
      })
    }
    cached = entry
  }
  return cached.rows
}

/**
 * The client file's decoded effects for one item effect name, or null: no accepted file, or no row
 * under any spelling of the name. Never rejects.
 */
export async function clientSpellEffects(name: string): Promise<ClientSpellEffects | null> {
  try {
    const found = await loadRows()
    if (found === null) return null
    for (const c of effectSpellCandidates(name)) {
      const row = found.rows[c.toLowerCase()]
      if (row) return { id: row.id, name: row.name, lines: describeClientSpell(row, found.names) }
    }
    return null
  } catch {
    return null
  }
}

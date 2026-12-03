// clientSpellEntries.ts — the spells the wiki has no page for, read off the PLAYER'S OWN
// `spells_us.txt` (Rulers of Kunark prep, 2026-12-03, owner ruling: nothing derived from Daybreak's
// file is committed or shipped). Pure over a string, like `spellsUsParse.ts`, and it reads rows
// through the same `realign`, so a layout this build never measured yields nothing.
//
// WHICH ROWS. An explicit id list, not a sweep: the client file carries the whole live game (class
// levels up to 130, beta test rows, mercenary abilities), so "every row a class can use at 51-60" is
// hundreds of spells EQ Legends does not have. The list is the melee and hybrid level 51-60
// disciplines and combat abilities in the classic discipline id block (4498-4690) that the wiki
// lacks, plus the two spells new in the 2026-12-01 patch (a datamine of that patch chose them).
// "51-60" is why an id is ON the list, not a filter on what a row states: every class level the
// player's file lists for a listed id is kept, so a discipline a pure melee class gets earlier (the
// shared Resistant and Fearless lines) shows at that class's own level.
//
// WHAT A ROW STATES, and only that (it never carries invented prose):
//   name, class levels (fields 36..51, "* Warrior - Level 52" exactly as the wiki writes them),
//   cast (8) and recast (10) ms, mana (14), endurance (raw 97, see ENDURANCE), duration (11/12, read
//   by `clientDurationTicks`), target type (30) and beneficial flag (28) in the wiki's own words
//   (both MEASURED, below), and the effect lines `describeClientSpell` decodes. No description and
//   no log messages, so the parser's message tables stay exactly as the wiki made them.
//
// TARGET TYPE AND POLARITY WERE CHECKED, not assumed: joining a client file to the wiki catalog by
// name, each target-type code below lines up with the wiki's own target words on the large majority
// of the spells both carry, and field 28 separates the wiki's Detrimental pages (0) from its
// Beneficial ones (non-zero).
//
// ENDURANCE IS RAW FIELD 97 (realigned 96). Checked the same way in kind: the column is filled almost
// only on rows melee classes use and almost never on rows that cost mana, which is the shape of an
// endurance cost. The wiki states no endurance anywhere, so the card labels it as the game file's.

import type { SpellEntry } from '../../shared/types'
import { describeClientSpell, parseClientSlots } from '../../shared/clientSpellEffects'
import { clientDurationTicks } from '../../shared/spellMetrics'
import { parseDurationMs } from '../../shared/spellDuration'
import type { ClientOverride, ClientSupplement } from '../data/clientSpellMerge'
import { realign } from './spellsUsParse'

/** The disciplines and combat abilities (kind 'discipline'), by id. */
export const CLIENT_DISCIPLINE_IDS: readonly number[] = [
  // WAR
  4503, 4681, 4672, 4514, 4499, 4674, 4682, 4501, 4675, 4670, 4498,
  // PAL, RNG, SHD, BRD, BST (shared: Resistant 4585, Fearless 4587, Deflection 4590)
  4585, 4587, 4500, 4590, 4518, 4506, 4519, 4520, 4504, 4516, 4586, 4671, 4678,
  // MNK
  4510, 4511, 4509, 4502, 4512, 4513, 4684, 4507, 4508,
  // ROG
  4685, 4673, 4505, 4515, 4517, 4677, 4676
]
/** New in the 2026-12-01 client patch: Bloodbound, Vigor Convert. */
export const CLIENT_NEW_SPELL_IDS: readonly number[] = [74150, 74153]

/**
 * Numbers a patch moved under a wiki page, by client id. `from` is the WIKI value being replaced
 * (ours to state); the new value is read off the player's row, never written here.
 */
interface OverrideSpec {
  id: number
  spell: string
  field: ClientOverride['field']
  from: string | number
  read: (f: readonly string[]) => string | number | undefined
}

const F = { id: 0, name: 1, cast: 8, recast: 10, durFormula: 11, duration: 12, mana: 14, beneficial: 28, target: 30, classFirst: 36, slots: 172 }
/** Raw 97 on the 191-field row; `realign` drops raw 77, so it is 96 here. */
const F_ENDURANCE = 96

const TARGET_TYPE: Readonly<Record<number, string>> = {
  3: 'Group', 4: 'PB AE', 5: 'Single', 6: 'Self', 8: 'Targeted AE', 13: 'Lifetap', 14: 'Pet', 51: 'Single Friendly (or Self)'
}

const OVERRIDES: readonly OverrideSpec[] = [
  // Manifest Elements, the magician epic click: the 2026-12-01 patch gave it a cast time.
  { id: 1936, spell: 'Manifest Elements', field: 'castTimeMs', from: 0, read: (f) => Number(f[F.cast]) || 0 },
  // Drain Touch: the same patch made it a lifetap-targeted spell.
  { id: 74132, spell: 'Drain Touch', field: 'targetType', from: 'Single', read: (f) => TARGET_TYPE[Number(f[F.target])] },
  // The Firiona Vie ports, renamed for the zone's new name in the same patch.
  ...([
    [2287, 'Portal to Firiona Vie'],
    [46843, 'Journey: Firiona Vie'],
    [58472, 'Teleport: Firiona Vie']
  ] as const).map(([id, old]): OverrideSpec => ({ id, spell: old, field: 'name', from: old, read: (f) => f[F.name] }))
]

const CLASS_NAMES = [
  'Warrior', 'Cleric', 'Paladin', 'Ranger', 'Shadow Knight', 'Druid', 'Monk', 'Bard',
  'Rogue', 'Shaman', 'Necromancer', 'Wizard', 'Magician', 'Enchanter', 'Beastlord', 'Berserker'
] as const

function classLevels(f: readonly string[]): { name: string; level: number }[] {
  const out: { name: string; level: number }[] = []
  CLASS_NAMES.forEach((name, i) => {
    const v = Number(f[F.classFirst + i])
    if (Number.isFinite(v) && v > 0 && v < 255) out.push({ name, level: v })
  })
  return out
}

/** `N seconds` / `N minutes` from whole ticks, in a form `parseDurationMs` reads back. */
function durationText(ticks: number): string {
  const sec = ticks * 6
  if (sec % 60 === 0) return `${String(sec / 60)} minute${sec === 60 ? '' : 's'}`
  return `${String(sec)} seconds`
}

function durationOf(f: readonly string[], level: number): Pick<SpellEntry, 'durationText' | 'durationMs'> {
  const formula = Number(f[F.durFormula]) || 0
  if (formula === 0) return { durationText: 'Instant', durationMs: null }
  const ticks = clientDurationTicks({ formula, value: Number(f[F.duration]) || 0 }, level)
  if (ticks === null || ticks <= 0) return { durationMs: null }
  const text = durationText(ticks)
  return { durationText: text, durationMs: parseDurationMs(text) }
}

/** The decoded effect lines, without the decoder's duration line (`durationText` states it). */
function effectLines(f: readonly string[], names: Readonly<Record<number, string>>): string[] {
  const row = {
    id: Number(f[F.id]),
    name: f[F.name],
    slots: parseClientSlots(f[F.slots]),
    durationFormula: Number(f[F.durFormula]) || 0,
    duration: Number(f[F.duration]) || 0
  }
  return describeClientSpell(row, names).filter((l) => !l.startsWith('Duration:'))
}

/** The optional fields, each present only when the file states it. */
function statedExtras(f: readonly string[], lines: string[], discipline: boolean): Partial<SpellEntry> {
  const out: Partial<SpellEntry> = {}
  const levels = classLevels(f)
  if (levels.length) out.classes = levels.map((l) => `* ${l.name} - Level ${String(l.level)}`).join(' ')
  const target = TARGET_TYPE[Number(f[F.target])]
  if (target) out.targetType = target
  if (lines.length) out.effects = lines
  const endurance = Number(f[F_ENDURANCE]) || 0
  if (endurance > 0) out.endurance = endurance
  // Mana only when the file states a cost: a discipline or combat ability is paid in endurance, and
  // a "Mana 0" row on its card would read as a claim about a spell it is not.
  const mana = Number(f[F.mana]) || 0
  if (mana > 0) out.mana = mana
  if (discipline) out.kind = 'discipline'
  return out
}

/** One realigned client row as a catalog entry, labelled `source: 'client'`. */
export function clientEntryOf(f: readonly string[], names: Readonly<Record<number, string>>, discipline: boolean): SpellEntry {
  const levels = classLevels(f)
  const minLevel = levels.length ? Math.min(...levels.map((l) => l.level)) : 60
  return {
    name: f[F.name],
    ...durationOf(f, minLevel),
    castTimeMs: Number(f[F.cast]) || 0,
    recastMs: Number(f[F.recast]) || 0,
    spellType: Number(f[F.beneficial]) === 0 ? 'Detrimental' : 'Beneficial',
    illusion: false,
    ...statedExtras(f, effectLines(f, names), discipline),
    source: 'client',
    clientSpellId: Number(f[F.id])
  }
}

function overridesFrom(rows: ReadonlyMap<number, string[]>): ClientOverride[] {
  const out: ClientOverride[] = []
  for (const o of OVERRIDES) {
    const row = rows.get(o.id)
    const to = row ? o.read(row) : undefined
    if (to === undefined || to === '' || to === o.from) continue
    out.push({ spell: o.spell, field: o.field, from: o.from, to })
  }
  return out
}

/**
 * The supplement from one client file's text. One pass. Ids the file does not carry are simply
 * absent, and a file whose rows `realign` refuses yields the empty supplement.
 */
export function clientSupplementFor(text: string): ClientSupplement {
  const disc = new Set(CLIENT_DISCIPLINE_IDS)
  const wanted = new Set([...CLIENT_DISCIPLINE_IDS, ...CLIENT_NEW_SPELL_IDS, ...OVERRIDES.map((o) => o.id)])
  const rows = new Map<number, string[]>()
  const names: Record<number, string> = {}
  for (const line of text.split('\n')) {
    if (!line) continue
    const f = realign(line.replace(/\r$/, '').split('^'))
    if (f === null) continue
    const id = Number(f[F.id])
    if (!Number.isFinite(id)) continue
    names[id] = f[F.name]
    if (wanted.has(id) && !rows.has(id)) rows.set(id, f)
  }
  const spells: SpellEntry[] = []
  for (const id of [...CLIENT_DISCIPLINE_IDS, ...CLIENT_NEW_SPELL_IDS]) {
    const f = rows.get(id)
    if (f?.[F.name]) spells.push(clientEntryOf(f, names, disc.has(id)))
  }
  spells.sort((a, b) => a.name.localeCompare(b.name))
  return { spells, overrides: overridesFrom(rows) }
}

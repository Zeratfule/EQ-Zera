// clientSpellRowsFixture.mts — SYNTHETIC `spells_us.txt` rows for the Kunark client-file supplement
// (tests/clientSpells.test.mts and tests/e2e/kunark-disciplines.e2e.mts).
//
// Daybreak's file never enters this repo, and neither does anything derived from it: every number
// below is INVENTED. What is real is only the shape (the 191-field 2026-12-01 layout, the effect-slot
// syntax) and the spell ids and names the supplement looks rows up by, which is what the test is
// about. The rows sit on the real columns `src/main/resist/clientSpellEntries.ts` reads.

/** One invented row. Unset class levels are 255 (cannot use), as the file writes them. */
export interface SyntheticSpell {
  id: number
  name: string
  castMs?: number
  recastMs?: number
  durFormula?: number
  duration?: number
  mana?: number
  beneficial?: number
  target?: number
  /** WAR CLR PAL RNG SHD DRU MNK BRD ROG SHM NEC WIZ MAG ENC BST BER */
  levels?: Partial<Record<'WAR' | 'PAL' | 'RNG' | 'SHD' | 'MNK' | 'BRD' | 'ROG' | 'BST' | 'BER', number>>
  endurance?: number
  slots: string
}

const CLASS_COLUMN = { WAR: 36, PAL: 38, RNG: 39, SHD: 40, MNK: 42, BRD: 43, ROG: 44, BST: 50, BER: 51 } as const

/** The row on the 191-field layout (raw indices; the slots are the last field). */
export function syntheticRow191(s: SyntheticSpell): string[] {
  const f = new Array<string>(191).fill('0')
  f[0] = String(s.id)
  f[1] = s.name
  f[8] = String(s.castMs ?? 0)
  f[10] = String(s.recastMs ?? 0)
  f[11] = String(s.durFormula ?? 0)
  f[12] = String(s.duration ?? 0)
  f[14] = String(s.mana ?? 0)
  f[28] = String(s.beneficial ?? 1)
  f[30] = String(s.target ?? 6)
  for (let c = 36; c <= 51; c++) f[c] = '255'
  for (const [cls, level] of Object.entries(s.levels ?? {})) f[CLASS_COLUMN[cls as keyof typeof CLASS_COLUMN]] = String(level)
  f[97] = String(s.endurance ?? 0)
  f[190] = s.slots
  return f
}

/** Invented rows for the ids the supplement reads. Numbers are made up; ids and names are the lookup. */
export const SYNTHETIC_KUNARK_SPELLS: readonly SyntheticSpell[] = [
  { id: 4503, name: 'Evasive Discipline', recastMs: 600000, durFormula: 11, duration: 20, levels: { WAR: 52 }, slots: '1|172|40|0|100|0' },
  { id: 4681, name: 'Bellow', recastMs: 20000, durFormula: 3, duration: 5, beneficial: 0, target: 5, levels: { WAR: 52 }, endurance: 150, slots: '1|92|100|0|100|0' },
  { id: 4500, name: 'Holyforge Discipline', recastMs: 900000, durFormula: 11, duration: 30, levels: { PAL: 55 }, slots: '1|169|150|-1|100|0' },
  { id: 4510, name: 'Stonestance Discipline', recastMs: 300000, durFormula: 11, duration: 2, levels: { MNK: 51 }, slots: '1|168|-70|0|100|0' },
  { id: 4585, name: 'Resistant Discipline', recastMs: 900000, durFormula: 11, duration: 40, levels: { WAR: 30, PAL: 51, MNK: 30 }, slots: '1|111|5|0|100|0' },
  { id: 74150, name: 'Bloodbound', durFormula: 3, duration: 100, slots: '1|559|120|0|100|20' },
  { id: 74153, name: 'Vigor Convert', castMs: 2000, recastMs: 5000, slots: '1|560|150|75|100|0' },
  // The override rows: the values the patch moved to, invented the same way.
  { id: 1936, name: 'Manifest Elements', castMs: 7000, mana: 400, slots: '1|33|1|0|100|0' },
  { id: 74132, name: 'Drain Touch', target: 13, slots: '1|0|-100|0|100|0' },
  { id: 2287, name: "Portal to Tomar's Terrorfields", castMs: 3000, target: 5, slots: '1|83|1|0|100|0' },
  // An unrelated row the supplement must ignore.
  { id: 9001, name: 'Unrelated Spell', levels: { WAR: 52 }, slots: '1|0|-5|0|100|0' }
]

/** A whole synthetic file, CRLF-joined like the real one. */
export function syntheticSpellsUs(spells: readonly SyntheticSpell[] = SYNTHETIC_KUNARK_SPELLS): string {
  return `${spells.map((s) => syntheticRow191(s).join('^')).join('\r\n')}\r\n`
}

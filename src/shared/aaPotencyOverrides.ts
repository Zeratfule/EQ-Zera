// aaPotencyOverrides.ts — hand-curated per-rank values for AAs whose wiki description does not
// state them (or states them wrongly), each saying where it came from and how sure we are.
//
// An entry here WINS over whatever shared/aaPotency.ts parses from the description. Keyed by
// `aaKey(name)` (case-folded client name). Each effect's `values` must have exactly `maxRank`
// entries — one per rank, `null` for a rank nobody has published — or the override is ignored and
// the parse stands (a wrong-length row is a data-entry slip, never a reason to show a shifted
// rank). `source` is the plain-English where-from + confidence the row shows on hover; it is copy,
// so no em dashes.
//
// Research pass 2026-11-28 (the integrator's): activated AAs were read from the client's
// spells_us.txt by name + numeral (Turn Summoned 8133-8135, Lay on Hands 13546-13555, Harm Touch
// 13531-13540; heal/damage at level 50 through the EQEmu level formula); passive AAs are not in
// the client, so those come from the sites named.

export interface AaPotencyOverrideEffect {
  /** a short plain-English label, e.g. "chance to resist charm" */
  label: string
  /** what each rank gives, unit included ("40%"); null = unknown */
  values: (string | null)[]
}

export interface AaPotencyOverride {
  effects: AaPotencyOverrideEffect[]
  /** where the values came from and how sure we are, in plain English (shown on hover) */
  source: string
  /** the page they were read from, when there is one */
  url: string | null
  /** one extra line worth knowing (a proc, a rank the catalog does not have) */
  note?: string
}

const GAME_FILES = "From the game's spell files"
const EQLWIKI = 'https://eqlwiki.com/Alternate_Advancement'

export const AA_POTENCY_OVERRIDES: Readonly<Record<string, AaPotencyOverride>> = {
  'turn summoned': {
    effects: [{ label: 'damage to an elemental target', values: ['400', '800', '1200'] }],
    source: GAME_FILES,
    url: null,
    note: 'Each use also has a 5% chance to trigger Infusion of Elemental Light I, which deals 32000 damage.'
  },
  'lay on hands': {
    effects: [{ label: 'heal at level 50 (scales with level)', values: ['5001', '6251', '7501', '8751', '10001', '11251', '12501', '13751', '15001', '16251'] }],
    source: GAME_FILES,
    url: null
  },
  'harm touch': {
    effects: [{ label: 'damage at level 50 (scales with level)', values: ['751', '751', '801', '801', '851', '851', '901', '901', '1001', '1001'] }],
    source: "Best reading of the game's spell files, not yet confirmed in game",
    url: null,
    note: 'Ranks 9 and 10 also add a damage over time effect.'
  },
  'quick evacuation': {
    effects: [{ label: 'less cast time on evacuation and succor', values: ['10%', '25%', '50%'] }],
    source: 'From eqlwiki.com (Wizard section), eqprogression.com and the eql-aa-calculator project',
    url: EQLWIKI
  },
  'unbound companion': {
    effects: [{ label: 'chance for pet to land a critical hit', values: ['2%', '4%', '6%'] }],
    source: 'From eqprogression.com, not yet confirmed in game',
    url: 'https://www.eqprogression.com/legends/magician-aa/'
  },
  banestrike: {
    effects: [{ label: 'melee damage and ability power', values: ['2%', '4%', '7%'] }],
    source: 'From eqlwiki.com',
    url: EQLWIKI,
    note: 'The wiki lists a 4th rank at 10%.'
  }
}

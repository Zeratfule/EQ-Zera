// itemUpgrade.ts — what an item's stat block reads at any ` +N` upgrade state.
//
// ============================================================================
// SOURCE (world-model law 1: never invent arithmetic)
// ============================================================================
// Every rule below is a TypeScript PORT of the EQLWiki shared item scaling engine:
//
//   repo      github.com/Maergoth/EQLWiki
//   files     extensions/ItemLevelSlider/item-scaling-core.js   (the engine)
//             extensions/ItemLevelSlider/item-scaling-rules.json (its coefficients)
//   commit    8b682a464eeeb234e60a9222218f7fee2809b5ad (2026-10-26, "Match intrinsic Void to the
//             ordinary resist curve"), the latest commit touching that folder on 2026-12-01
//   rules     schemaVersion 1, engineVersion 1, rules REVISION 4
//   licence   MIT, Copyright (c) 2026 Maergoth (extensions/ItemLevelSlider/item-scaling-core.LICENSE);
//             the full notice is reproduced in this repo's NOTICE file
//
// The wiki's item-page slider and the EQL-EOZ app both run that engine, and the wiki recalibrated
// it against in-game screenshots in October 2026 (revisions 2 to 4). This file is a clean port, not
// a vendored copy: the arithmetic, the branch order, the rounding spellings and the rule
// coefficients are the engine's, and `tests/itemUpgrade.test.mts` carries the engine's own test
// vectors (ops/test-item-scaling-core.cjs at the same commit) plus a regression table of
// in-game observations (`tests/fixtures/itemScalingObservations.json`). If the wiki ships a new
// rules revision, re-port it here and bump `ITEM_SCALING_SOURCE`.
//
// The wiki page `MediaWiki:ItemLevelMultipliers` ({1:1.3, 2:1.6, …}) is DEAD DATA: no module loads
// it and it contradicts the real progression. It is not ported. Do not port it.
//
// ============================================================================
// THE STATE
// ============================================================================
// An upgrade state is the in-game item window's `Tier N   x / y` row:
//   full     = N, the tier, 0..10
//   fraction = x, merge exp banked toward the next tier, 0 .. 2^full - 1  (y IS 2^full,
//              which `itemStats.expToNextTier` already states: one home for that curve)
// so effectiveLevel = full + fraction / 2^full, the percent label is effectiveLevel * 10, and
// totalProgression = 2^full + fraction (the argument the WEIGHT and ACCURACY curves take). Tier 10
// is the cap and banks nothing, so there are exactly 1024 reachable states.
//
// ============================================================================
// THE RULES (rules revision 4)
// ============================================================================
// PRIMARY  AC, HP, MP, END, the seven attributes, the five ordinary resists, and an AUTHORED
//          SV Void / SV Corruption (revision 4: intrinsic Void uses the ordinary resist curve):
//            base 0            → 0
//            0 < base <= 10    → base + full                         (fraction ignored)
//            base > 10         → floor(base + base * effective / 10) (revision 2: NOT rounded)
//            -10 <= base < 0   → min(0, base + full)
//            base < -10        → min(0, base + excelRound(|base| * effective / 10))
// DAMAGE   standalone weapon DMG > 0: base + floor(base * effective / 10)
// BACKSTAB base > 0: base + floor(base * effective / 20)
// RANGE    base >= 0: base + 10 * full
// FLAT     HP/Mana/End regen and Haste, base > 0: base + full
// WEIGHT   base > 0.1: ceil to one decimal of base * (1 - 0.09 * log2(totalProgression)), clamped
//          at 0. At a WHOLE tier the product is evaluated in exact decimal integers (revision 3), so
//          3.0 at tier 10 is 0.3 and 1.0 is 0.1; the old IEEE754 overshoot is gone.
// ACCURACY a WEAPON (standalone DMG > 0, and not an ammo-only slot) gains
//          floor(25 * log2(totalProgression)) / 10 percent above tier 0. An authored percentage
//          Accuracy on a weapon adds that bonus to its own base; a unitless one is left alone.
// SV VOID  an item with no authored Void that states two or more DISTINCT qualifying fields (every
//          PRIMARY key except Void itself, plus the three regens; a known zero counts) gains a
//          generated `SV VOID: +full` (whole tiers only). Haste, Attack, DMG, Backstab, delay and
//          weight never qualify.
// Everything else (Delay, Dmg Bonus, elemental/bane DMG, Attack, heroics, Size, effects) is copied.
//
// APP-SIDE ADAPTER DECISIONS (the engine leaves these to its consumer):
//   - Keys keep this app's spellings: `WEIGHT` (engine: WT), and `SV_VOID` / `SV_CORRUPTION` stay
//     two keys (the engine folds both into SV_CORRUPTION) because the Gear table indexes both. Both
//     are treated as the one intrinsic Void. `ATK DELAY` folds to DELAY (copied either way). A bare
//     `REGEN` is NOT folded to HP regen: the engine does not know it, so it is copied unscaled and
//     does not qualify for Void (no committed page writes a bare `Regen:` today).
//   - The engine reads rows only. Pages that spell `SV. Void: +1` or `Accuracy: +2.5%` are made
//     rows by the stat parser (`itemStats.PUNCTUATED_VOID`, and `withFlagFiledStats` for the
//     stored corpus), so they scale and suppress the generated duplicate like any other row.
//   - Stat ROWS keyed `Damage` / `Base DMG` normalize to DMG but are not scaled here: only the
//     block's structural `dmg` is the standalone weapon DMG. No committed page has such a row.

import type { ItemStat, ItemStatBlock } from './itemStats'
import { ITEM_MAX_TIER } from './itemStats'

// ---- provenance + rules ----------------------------------------------------------

/** Where these formulas come from. Shown nowhere as numbers; cited by the header and credits. */
export const ITEM_SCALING_SOURCE = {
  repo: 'Maergoth/EQLWiki',
  path: 'extensions/ItemLevelSlider/item-scaling-core.js',
  commit: '8b682a464eeeb234e60a9222218f7fee2809b5ad',
  rulesRevision: 4,
  licence: 'MIT'
} as const

/** item-scaling-rules.json at `ITEM_SCALING_SOURCE.commit`, verbatim apart from the casing. */
const RULES = {
  maxTier: 10,
  primary: { smallThreshold: 10, divisor: 10 },
  damage: { divisor: 10 },
  backstab: { divisor: 20 },
  range: { perTier: 10 },
  flat: { perTier: 1 },
  weight: { perLog2: 0.09, minimumBase: 0.1, precision: 1 },
  accuracy: { perLog2: 2.5, precision: 1 },
  void: { minimumQualifiers: 2, perTier: 1 }
} as const

// ---- state ---------------------------------------------------------------------

/** The in-game `Tier N   x / y` row: `full` = N, `fraction` = x (and y is always 2^full). */
export interface ItemUpgradeState {
  full: number
  fraction: number
}

export const ITEM_UPGRADE_BASE: ItemUpgradeState = { full: 0, fraction: 0 }

/** Total number of reachable states (0..9 with their fractions, plus the capped tier 10). */
export const ITEM_UPGRADE_STATE_COUNT = 1024

/**
 * The only legal spelling of a state (the engine's `normalizeRank`): `full` an integer in 0..10,
 * `fraction` an integer in 0 .. 2^full - 1, and FORCED to 0 at both ends. Everything downstream
 * may assume a normalized state; `scaleStatBlock` normalizes what it is handed.
 */
export function normalizeUpgradeState(state: ItemUpgradeState): ItemUpgradeState {
  // `|| 0` is the engine's `Number(x) || 0`: NaN reads as zero.
  const full = Math.max(0, Math.min(ITEM_MAX_TIER, Math.floor(state.full || 0)))
  if (full === 0 || full === RULES.maxTier) return { full, fraction: 0 }
  const denom = 2 ** full
  return { full, fraction: Math.max(0, Math.min(denom - 1, Math.floor(state.fraction || 0))) }
}

/**
 * THE ONE READING OF A ` +N` THE GAME WROTE DOWN (JOS-416).
 *
 * An inventory dump (and an item name anywhere else the client prints one) states the TIER and
 * stops: the `x / y` half of the item window's row is in no file this app can read. So a name that
 * says ` +5` is `{full: 5, fraction: 0}`, and a name that says nothing at all is the BASE state
 * rather than a guess. That makes every number derived from it a FLOOR on what the item really
 * reads, which is the only safe direction, and it is written here, not at each call site, so the
 * Character sheet's gear sum and the Gear tab's comparison cannot drift into two readings of the
 * same suffix.
 *
 * `undefined` is "the name carried no suffix", NEVER tier 0 arriving by another road; both answer
 * `ITEM_UPGRADE_BASE` because an un-upgraded item and an item at tier 0 read identically.
 */
export function upgradeStateForTier(tier: number | undefined): ItemUpgradeState {
  return tier === undefined ? ITEM_UPGRADE_BASE : normalizeUpgradeState({ full: tier, fraction: 0 })
}

/** `full + fraction / 2^full`: the slider's position, and the multiplier every stat reads. */
export function effectiveLevel(state: ItemUpgradeState): number {
  const s = normalizeUpgradeState(state)
  return s.full + s.fraction / 2 ** s.full
}

/** `2^full + fraction`: merge exp banked in total. The WEIGHT and ACCURACY curves take its log2. */
export function totalProgression(state: ItemUpgradeState): number {
  const s = normalizeUpgradeState(state)
  return 2 ** s.full + s.fraction
}

/** The headline percentage: `effectiveLevel * 10` (tier 2 + 3/4 → 27.5). */
export function upgradePercent(state: ItemUpgradeState): number {
  return effectiveLevel(state) * 10
}

/** `upgradePercent` as the window draws it: `+27.5%`, `+30%`, `+100%`. */
export function percentLabel(state: ItemUpgradeState): string {
  return `+${Number(upgradePercent(state).toFixed(3)).toString()}%`
}

// ---- rounding + exact decimals (ported verbatim) ---------------------------------

/** Round half AWAY FROM ZERO (Excel's ROUND), exactly the engine's spelling. */
export function excelRound(value: number): number {
  return value >= 0 ? Math.floor(value + 0.5) : Math.ceil(value - 0.5)
}

/** The engine's `decimalFraction`: a finite number as an exact numerator / 10^k, or null. */
function decimalFraction(value: number): { numerator: number; denominator: number } | null {
  const parts = String(value).split(/e/i)
  const decimal = parts[0].split('.')
  let numerator = Number(decimal.join(''))
  let power = (decimal[1] ?? '').length - Number(parts[1] ?? 0)
  while (power > 0 && numerator % 10 === 0) {
    numerator /= 10
    power--
  }
  if (power < 0) {
    numerator *= 10 ** -power
    power = 0
  }
  const denominator = 10 ** power
  return Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator) ? { numerator, denominator } : null
}

/**
 * The engine's `wholeRankWeight` (rules revision 3): `ceil(base * (1 - perRank * rank) * factor) /
 * factor` in checked safe integers, so an exact decimal boundary is never pushed up a tenth by a
 * float overshoot. Null when the integers would not be safe (the caller then uses the float curve).
 */
function wholeRankWeight(base: number, rank: number, perRank: number, factor: number): number | null {
  const weight = decimalFraction(base)
  const rate = decimalFraction(perRank)
  if (!weight || !rate || !Number.isSafeInteger(rate.numerator * rank)) return null
  const remaining = rate.denominator - rate.numerator * rank
  let numerator = weight.numerator * remaining
  const denominator = weight.denominator * rate.denominator
  if (
    !Number.isSafeInteger(numerator) ||
    !Number.isSafeInteger(numerator * factor) ||
    !Number.isSafeInteger(denominator) ||
    denominator <= 0
  ) {
    return null
  }
  numerator *= factor
  const remainder = numerator % denominator
  return ((numerator - remainder) / denominator + (remainder > 0 ? 1 : 0)) / factor
}

// ---- stat keys ------------------------------------------------------------------

/**
 * How a stat key scales. `unchanged` is the DEFAULT and covers everything the engine leaves alone:
 * heroic stats, Attack, Dmg Bon, elemental and bane DMG, Size, Rec Level, charges, effect
 * magnitudes. `delay` is the same answer kept as its own arm because DELAY not scaling is the
 * reason a weapon's damage ratio improves. `accuracy` only moves on a weapon (see `scaleStatBlock`).
 */
export type UpgradeStatClass =
  | 'primary'
  | 'flat'
  | 'damage'
  | 'backstab'
  | 'range'
  | 'accuracy'
  | 'delay'
  | 'weight'
  | 'unchanged'

/**
 * The engine's ALIASES table, folded onto this app's canonical spellings (WEIGHT, SV_VOID), plus
 * the parser's `ATK DELAY` (DELAY never scales, so this changes no number).
 * Matching is on the WHOLE normalized key, which is what keeps `HEROIC STR` out of `STR`.
 */
const KEY_ALIASES: Readonly<Record<string, string>> = {
  DAMAGE: 'DMG',
  BASE_DMG: 'DMG',
  MANA: 'MP',
  ENDURANCE: 'END',
  ENDUR: 'END',
  BACKSTAB_DMG: 'BACKSTAB',
  BACKSTAB_DAMAGE: 'BACKSTAB',
  WT: 'WEIGHT',
  STRENGTH: 'STR',
  STAMINA: 'STA',
  AGILITY: 'AGI',
  DEXTERITY: 'DEX',
  WISDOM: 'WIS',
  INTELLIGENCE: 'INT',
  CHARISMA: 'CHA',
  MAGIC: 'SV_MAGIC',
  FIRE: 'SV_FIRE',
  COLD: 'SV_COLD',
  POISON: 'SV_POISON',
  DISEASE: 'SV_DISEASE',
  RESISTMAGIC: 'SV_MAGIC',
  RESISTFIRE: 'SV_FIRE',
  RESISTCOLD: 'SV_COLD',
  RESISTPOISON: 'SV_POISON',
  RESISTDISEASE: 'SV_DISEASE',
  RESISTCORRUPTION: 'SV_CORRUPTION',
  SVCORRUPTION: 'SV_CORRUPTION',
  CORRUPTION: 'SV_CORRUPTION',
  SVVOID: 'SV_VOID',
  VOID: 'SV_VOID',
  RESISTVOID: 'SV_VOID',
  HPREGEN: 'HP_REGEN',
  MANAREGEN: 'MANA_REGEN',
  ENDURANCEREGEN: 'END_REGEN',
  ENDURANCE_REGEN: 'END_REGEN',
  ENDUR_REGEN: 'END_REGEN',
  MP_REGEN: 'MANA_REGEN',
  HP_REGENERATION: 'HP_REGEN',
  MANA_REGENERATION: 'MANA_REGEN',
  ENDURANCE_REGENERATION: 'END_REGEN',
  // app-only parser spelling
  ATK_DELAY: 'DELAY'
}

/** `sv magic` / `SV. Void` / `Mana Regen` → `SV_MAGIC` / `SV_VOID` / `MANA_REGEN`. */
export function normalizeStatKey(key: string): string {
  const k = key
    .trim()
    .replace(/:+$/, '')
    .trim()
    .replace(/[\s.-]+/g, '_')
    .toUpperCase()
  return KEY_ALIASES[k] ?? k
}

/** The engine's PRIMARY list: the generated-Void qualifiers before the regens are added. */
const PRIMARY_KEYS: readonly string[] = [
  'AC', 'HP', 'MP', 'END', 'STR', 'STA', 'AGI', 'DEX', 'WIS', 'INT', 'CHA',
  'SV_MAGIC', 'SV_FIRE', 'SV_COLD', 'SV_POISON', 'SV_DISEASE'
]
const FLAT_KEYS: readonly string[] = ['HP_REGEN', 'MANA_REGEN', 'END_REGEN', 'HASTE']
/** Distinct fields that count toward a generated SV VOID. Intrinsic Void is NOT one of them. */
const VOID_QUALIFIERS: ReadonlySet<string> = new Set([...PRIMARY_KEYS, 'HP_REGEN', 'MANA_REGEN', 'END_REGEN'])

/** An authored Void (either spelling). It scales as a primary stat and is never a qualifier. */
function isIntrinsicVoid(normalizedKey: string): boolean {
  return normalizedKey === 'SV_VOID' || normalizedKey === 'SV_CORRUPTION'
}

/** Which rule a key scales by. Takes a RAW key; normalization happens here. */
export function upgradeStatClass(key: string): UpgradeStatClass {
  const k = normalizeStatKey(key)
  if (PRIMARY_KEYS.includes(k) || isIntrinsicVoid(k)) return 'primary'
  if (FLAT_KEYS.includes(k)) return 'flat'
  switch (k) {
    case 'DMG':
      return 'damage'
    case 'BACKSTAB':
      return 'backstab'
    case 'RANGE':
      return 'range'
    case 'WEIGHT':
      return 'weight'
    case 'ACCURACY':
      return 'accuracy'
    case 'DELAY':
      return 'delay'
    default:
      return 'unchanged'
  }
}

// ---- the scaling rules ----------------------------------------------------------

/** PRIMARY: see the header. Tier 0 and a zero base return the base untouched. */
export function scalePrimary(base: number, state: ItemUpgradeState): number {
  const s = normalizeUpgradeState(state)
  if (!Number.isFinite(base) || s.full <= 0) return base
  if (base === 0) return 0
  const small = RULES.primary.smallThreshold
  if (base > 0 && base <= small) return base + s.full
  const effective = effectiveLevel(s)
  if (base > small) return Math.floor(base + (base * effective) / RULES.primary.divisor)
  return Math.min(
    0,
    base + (Math.abs(base) <= small ? s.full : excelRound((Math.abs(base) * effective) / RULES.primary.divisor))
  )
}

function scalePercentOf(base: number, state: ItemUpgradeState, divisor: number): number {
  const s = normalizeUpgradeState(state)
  if (!Number.isFinite(base) || s.full <= 0) return base
  return base > 0 ? base + Math.floor((base * effectiveLevel(s)) / divisor) : base
}

/** WEAPON DMG: `base + floor(base * effective / 10)`, reading the fraction. */
export function scaleDamage(base: number, state: ItemUpgradeState): number {
  return scalePercentOf(base, state, RULES.damage.divisor)
}

/** BACKSTAB: `base + floor(base * effective / 20)`, reading the fraction. */
export function scaleBackstab(base: number, state: ItemUpgradeState): number {
  return scalePercentOf(base, state, RULES.backstab.divisor)
}

/** RANGE: `base + 10 * full` for a non-negative base; fraction ignored. */
export function scaleRange(base: number, state: ItemUpgradeState): number {
  const s = normalizeUpgradeState(state)
  if (!Number.isFinite(base) || s.full <= 0) return base
  return base >= 0 ? base + RULES.range.perTier * s.full : base
}

/** FLAT (the three regens, Haste): `base + full`, fraction ignored. */
export function scaleFlat(base: number, state: ItemUpgradeState): number {
  const s = normalizeUpgradeState(state)
  if (!Number.isFinite(base) || s.full <= 0) return base
  return base > 0 ? base + RULES.flat.perTier * s.full : base
}

/**
 * WEIGHT. The `base <= 0.1` test is an ENTRY GUARD (a feather-light item is never touched), not an
 * output clamp; the output clamps at 0. Whole tiers use exact decimal integers (`wholeRankWeight`),
 * fractional states the engine's float curve, both CEILED to one decimal.
 */
export function scaleWeight(base: number, state: ItemUpgradeState): number {
  const s = normalizeUpgradeState(state)
  if (!Number.isFinite(base) || s.full <= 0 || !(base > RULES.weight.minimumBase)) return base
  const factor = 10 ** RULES.weight.precision
  const whole = s.fraction === 0 ? wholeRankWeight(base, s.full, RULES.weight.perLog2, factor) : null
  if (whole !== null) return Math.max(0, whole)
  const progress = s.fraction === 0 ? s.full : Math.log(2 ** s.full + s.fraction) / Math.LN2
  return Math.max(0, Math.ceil(base * (1 - RULES.weight.perLog2 * progress) * factor) / factor)
}

/** The weapon ACCURACY bonus in percent: `floor(25 * log2(2^full + fraction)) / 10`, 0 at tier 0. */
export function accuracyBonus(state: ItemUpgradeState): number {
  const s = normalizeUpgradeState(state)
  const factor = 10 ** RULES.accuracy.precision
  return s.full <= 0
    ? 0
    : Math.floor(factor * RULES.accuracy.perLog2 * (Math.log(2 ** s.full + s.fraction) / Math.LN2)) / factor
}

// ---- stat-value text ------------------------------------------------------------

/** `+15` → 15, `36%` → 36, `-5` → -5. `undefined` when the value states no number. */
function statNumber(value: string): number | undefined {
  const m = /-?\d+(?:\.\d+)?/.exec(value)
  return m ? Number(m[0]) : undefined
}

function statRows(block: ItemStatBlock): ItemStat[] {
  return [...block.stats, ...block.saves]
}

/** The item already states a Void / Corruption save of its own (in any spelling). */
function statesVoid(block: ItemStatBlock): boolean {
  return statRows(block).some((s) => isIntrinsicVoid(normalizeStatKey(s.key)))
}

/** The item already states an Accuracy line of its own (percent or unitless). */
function statesAccuracy(block: ItemStatBlock): boolean {
  return statRows(block).some((s) => normalizeStatKey(s.key) === 'ACCURACY')
}

/**
 * The engine's `weaponEligible`: a standalone DMG above zero, on anything but an ammo-only slot
 * (a bow's `RANGE` slot, or a throwing item that is also PRIMARY/SECONDARY, still counts).
 */
export function isScalingWeapon(block: ItemStatBlock): boolean {
  if (!(block.dmg !== undefined && block.dmg > 0)) return false
  const slots = (block.slot ?? '').toUpperCase()
  return !(/\bAMMO\b/.test(slots) && !/\b(?:PRIMARY|SECONDARY|RANGE)\b/.test(slots))
}

/** Distinct qualifying keys the block states with a known number (a stated zero counts). */
function voidQualifiers(block: ItemStatBlock): Set<string> {
  const found = new Set<string>()
  if (block.ac !== undefined && Number.isFinite(block.ac)) found.add('AC')
  for (const st of statRows(block)) {
    const k = normalizeStatKey(st.key)
    if (VOID_QUALIFIERS.has(k) && statNumber(st.value) !== undefined) found.add(k)
  }
  return found
}

/** Whether an upgraded copy of this block gains the generated `SV VOID: +full` line. */
export function synthesizesVoidSave(block: ItemStatBlock, state: ItemUpgradeState): boolean {
  if (normalizeUpgradeState(state).full === 0) return false
  // An item that already states Void keeps its own (scaled) line; we never draw a second.
  if (statesVoid(block)) return false
  return voidQualifiers(block).size >= RULES.void.minimumQualifiers
}

/** The generated Accuracy percent this block gains at `state`, or undefined when it gains none. */
export function generatedAccuracy(block: ItemStatBlock, state: ItemUpgradeState): number | undefined {
  const s = normalizeUpgradeState(state)
  if (s.full === 0 || !isScalingWeapon(block) || statesAccuracy(block)) return undefined
  return accuracyBonus(s)
}

/** The key a generated Accuracy row carries; `statLabel` draws it as "Weapon Accuracy". */
export const WEAPON_ACCURACY_KEY = 'WEAPON ACCURACY'

/**
 * A scaled number as the wiki slider prints it (itemlevelslider.js `formatSignedValue` at the same
 * commit): an integer within 1e-7 prints as one, anything else to three decimals with trailing zeros
 * trimmed, so `0.3 + 11.4` (0.30000000000000004 + …) reads "11.7", never a float tail.
 */
function formatScaled(value: number): string {
  if (Math.abs(value - Math.round(value)) < 0.0000001) return String(Math.round(value))
  return value.toFixed(3).replace(/\.?0+$/, '')
}

/**
 * Re-render a scaled value in the SOURCE's own spelling: the leading `+` survives only if the item
 * wrote one, and any trailing unit (`%`) is carried across verbatim.
 */
function renderStatValue(source: string, scaled: number): string {
  const hadPlus = /^\s*\+/.test(source)
  const suffix = /\d\s*(%)\s*$/.exec(source)?.[1] ?? ''
  const text = formatScaled(scaled)
  const body = scaled > 0 && hadPlus ? `+${text}` : text
  return `${body}${suffix}`
}

function scaleStat(stat: ItemStat, state: ItemUpgradeState, weapon: boolean): ItemStat {
  const cls = upgradeStatClass(stat.key)
  const base = statNumber(stat.value)
  if (base === undefined) return stat
  let scaled: number
  switch (cls) {
    case 'primary':
      scaled = scalePrimary(base, state)
      break
    case 'flat':
      scaled = scaleFlat(base, state)
      break
    case 'backstab':
      scaled = scaleBackstab(base, state)
      break
    case 'range':
      scaled = scaleRange(base, state)
      break
    case 'accuracy':
      // Only a PERCENT Accuracy on a weapon is the bonus the engine scales; unitless is legacy.
      if (!weapon || !/%\s*$/.test(stat.value)) return stat
      scaled = base + accuracyBonus(state)
      break
    default:
      return stat
  }
  return scaled === base ? stat : { key: stat.key, value: renderStatValue(stat.value, scaled) }
}

/** WT is stored as TEXT ("3.0"); its first number is the weight, and an unscaled one survives verbatim. */
function scaleWeightText(weight: string | undefined, state: ItemUpgradeState): string | undefined {
  if (weight === undefined) return undefined
  const base = statNumber(weight)
  if (base === undefined) return weight
  const scaled = scaleWeight(base, state)
  return scaled === base ? weight : scaled.toFixed(RULES.weight.precision)
}

/** Range is TEXT too, and scales only when it is ONE number (a `100/200/300` triple is left alone). */
function scaleRangeText(range: string | undefined, state: ItemUpgradeState): string | undefined {
  if (range === undefined || !/^\s*[+-]?\d+(?:\.\d+)?\s*$/.test(range)) return range
  const base = Number(range)
  const scaled = scaleRange(base, state)
  return scaled === base ? range : String(scaled)
}

// ---- the API --------------------------------------------------------------------

/**
 * The same item at `state`. Returns a NEW block; the input is never mutated.
 *
 * DELAY never scales, which is the whole reason a weapon's damage RATIO improves: the ratio a
 * caller draws is `damageRatio(scaled.dmg, scaled.atkDelay)`, scaled DMG over the BASE delay,
 * rendered `.toFixed(2)` exactly as the item window does (Thelvorn at tier 2 + 3/4 is 25/26 →
 * "0.96").
 *
 * The two GENERATED lines are appended after the block's own rows, so a caller that pairs rows by
 * index sees them as additions: `SV VOID: +full` at the end of `saves`, and the weapon's
 * `WEAPON ACCURACY: +x%` at the end of `stats`.
 *
 * Everything the engine leaves alone is COPIED, not recomputed: flags, slot, class/race, skill,
 * Dmg Bon, Size, effects, exaltation sockets and `extras`.
 */
export function scaleStatBlock(block: ItemStatBlock, state: ItemUpgradeState): ItemStatBlock {
  const s = normalizeUpgradeState(state)
  const weapon = isScalingWeapon(block)
  const stats = block.stats.map((st) => scaleStat(st, s, weapon))
  const saves = block.saves.map((sv) => scaleStat(sv, s, weapon))
  const accuracy = generatedAccuracy(block, s)
  if (accuracy !== undefined) stats.push({ key: WEAPON_ACCURACY_KEY, value: `+${formatScaled(accuracy)}%` })
  if (synthesizesVoidSave(block, s)) saves.push({ key: 'SV VOID', value: `+${String(s.full * RULES.void.perTier)}` })

  return {
    ...block,
    stats,
    saves,
    ...(block.ac === undefined ? {} : { ac: scalePrimary(block.ac, s) }),
    ...(block.dmg === undefined ? {} : { dmg: scaleDamage(block.dmg, s) }),
    ...(block.backstab === undefined ? {} : { backstab: scaleBackstab(block.backstab, s) }),
    ...(block.range === undefined ? {} : { range: scaleRangeText(block.range, s) }),
    weight: scaleWeightText(block.weight, s),
    flags: [...block.flags],
    effects: [...block.effects],
    exaltationSlots: [...block.exaltationSlots],
    extras: [...block.extras]
  }
}

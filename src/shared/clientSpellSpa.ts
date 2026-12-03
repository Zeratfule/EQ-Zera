// clientSpellSpa.ts — what a spell effect id (SPA) in the client's `spells_us.txt` MEANS, as plain
// English, for the item-effect card's "From the game's spell file" section (owner, 2026-12-01).
//
// THE IDS ARE THE GAME'S, THE NAMES ARE EQEmu's public `spdat.h` SPA list (SE_CurrentHP = 0,
// SE_ArmorClass = 1, ... SE_ReduceSkillTimer = 227, SE_ResourceTap = 457). Only ids whose meaning
// is settled there AND whose numbers read the same way on every row are listed; every other id is
// printed by the decoder as `Effect <id> (unknown)` with its raw numbers, never guessed at.
//
// Each entry is one of three shapes:
//   * `stat`   — a signed magnitude: "Increase <label> by N" / "Decrease <label> by N", with the
//                level formula and cap appended by the decoder. `unit` is appended to the number.
//   * `flag`   — a fixed phrase that takes no number ("Root", "Levitate").
//   * `custom` — anything whose numbers mean something else (a skill id, a spell id, a percent
//                offset from 100); the function receives the slot and the referenced-spell names.

import { skillName } from './clientSpellSkills'

export interface ClientEffectSlot {
  /** 1-based slot number as the file writes it */
  slot: number
  /** the effect id (SPA) */
  spa: number
  base: number
  /** EQEmu's `base2` / limit value: a skill id, a spell id or a resource selector, per SPA */
  limit: number
  /** the level formula: 100 = fixed, 101..105 = scales with level (see clientSpellEffects.ts) */
  calc: number
  /** the cap the formula grows to */
  max: number
}

/** Names of spells a slot or the row references (procs, recourse), by id. */
export type SpellNames = Readonly<Record<number, string>>

export type SpaMeaning =
  | { kind: 'stat'; label: string; unit?: string; perTick?: boolean }
  | { kind: 'flag'; text: string }
  | { kind: 'custom'; text: (s: ClientEffectSlot, names: SpellNames) => string }

const stat = (label: string, unit = '', perTick = false): SpaMeaning => ({ kind: 'stat', label, unit, perTick })
const flag = (text: string): SpaMeaning => ({ kind: 'flag', text })
const custom = (text: (s: ClientEffectSlot, names: SpellNames) => string): SpaMeaning => ({ kind: 'custom', text })

const signed = (n: number, label: string, unit = ''): string =>
  `${n < 0 ? 'Decrease' : 'Increase'} ${label} by ${String(Math.abs(n))}${unit}`

const PER_LEVEL: Readonly<Record<number, string>> = {
  101: 'grows 1 per 2 levels',
  102: 'grows 1 per level',
  103: 'grows 2 per level',
  104: 'grows 3 per level',
  105: 'grows 4 per level'
}

/** How a magnitude grows with the caster's level (calc 101..105), in words; '' when fixed. */
export function levelGrowth(calc: number): string {
  if (calc === 0 || calc === 100) return ''
  return PER_LEVEL[calc] ?? `formula ${String(calc)}`
}

/**
 * A percent written as an offset from 100 (attack speed: 130 = +30%, 70 = -30%). Haste (`11|101|0|102|150`)
 * grows with level up to `max`, which is written on the same offset: 150 = 50%.
 */
const fromHundred = (label: string): SpaMeaning =>
  custom((s) => {
    const grow = levelGrowth(s.calc)
    const cap = s.max > 100 ? `, up to ${String(s.max - 100)}%` : ''
    return `${signed(s.base - 100, label, '%')}${grow ? ` (${grow}${cap})` : ''}`
  })

const spellRef = (id: number, names: SpellNames): string => names[id] ?? `spell #${String(id)}`

/** A focus band: `base` and `limit` are the two ends of the percent range, whichever is larger. */
const focusRange = (label: string, verb = 'Increase'): SpaMeaning =>
  custom((s) => {
    const ends = [s.base, s.limit].map(Math.abs).filter((n) => n > 0)
    if (ends.length === 0) return `${verb} ${label}`
    const lo = Math.min(...ends)
    const hi = Math.max(...ends)
    return lo === hi ? `${verb} ${label} by ${String(hi)}%` : `${verb} ${label} by ${String(lo)}% to ${String(hi)}%`
  })

const skillOf =(limit: number): string => (limit < 0 || limit >= 255 ? 'all skills' : skillName(limit))

/** SPA id → meaning. See the header for what earns a row here. */
export const SPA_MEANINGS: Readonly<Record<number, SpaMeaning>> = {
  0: stat('Hitpoints', '', true),
  1: stat('AC'),
  2: stat('Attack'),
  3: stat('Movement Speed', '%'),
  4: stat('Strength'),
  5: stat('Dexterity'),
  6: stat('Agility'),
  7: stat('Stamina'),
  8: stat('Intelligence'),
  9: stat('Wisdom'),
  10: stat('Charisma'),
  11: fromHundred('Attack Speed'),
  12: flag('Invisibility'),
  13: flag('See Invisible'),
  14: flag('Water Breathing'),
  15: stat('Mana', '', true),
  20: flag('Blind'),
  21: custom((s) => `Stun for ${String(s.base / 1000)}s${s.max > 0 ? ` (up to level ${String(s.max)})` : ''}`),
  22: custom((s) => `Charm${s.max > 0 ? ` (up to level ${String(s.max)})` : ''}`),
  23: flag('Fear'),
  26: flag('Gate to your bind point'),
  27: custom((s) => `Cancel Magic (${String(s.base)})`),
  28: flag('Invisibility versus Undead'),
  29: flag('Invisibility versus Animals'),
  31: custom((s) => `Mesmerize${s.max > 0 ? ` (up to level ${String(s.max)})` : ''}`),
  32: custom((s) => `Summon an item (item #${String(s.base)})`),
  35: stat('Disease Counter'),
  36: stat('Poison Counter'),
  40: flag('Divine Aura (invulnerable)'),
  42: flag('Shadow Step'),
  46: stat('Fire Resist'),
  47: stat('Cold Resist'),
  48: stat('Poison Resist'),
  49: stat('Disease Resist'),
  50: stat('Magic Resist'),
  55: custom((s) => `Absorb ${String(Math.abs(s.base))} damage`),
  57: flag('Levitate'),
  58: flag('Illusion'),
  59: custom((s) => `Damage Shield: ${String(Math.abs(s.base))} damage to attackers`),
  63: flag('Memory Blur'),
  65: flag('Infravision'),
  66: flag('Ultravision'),
  69: stat('Max Hitpoints'),
  79: stat('Hitpoints (once)'),
  83: flag('Teleport'),
  85: custom((s, n) => `Add melee proc: ${spellRef(s.base, n)}`),
  88: flag('Evacuate'),
  92: stat('Hate'),
  94: flag('Fades if you enter combat'),
  96: flag('Silence'),
  97: stat('Max Mana'),
  98: fromHundred('Attack Speed'),
  99: flag('Root'),
  100: stat('Hitpoints', '', true),
  101: flag('Complete Heal'),
  111: stat('All Resists'),
  112: stat('Casting Level'),
  113: flag('Summon a mount'),
  116: stat('Curse Counter'),
  119: stat('Attack Speed (overhaste)', '%'),
  124: focusRange('spell damage'),
  125: focusRange('healing'),
  127: focusRange('spell casting speed'),
  128: focusRange('spell duration'),
  129: focusRange('spell range'),
  132: focusRange('spell mana cost', 'Decrease'),
  134: custom((s) => `Limit: spells up to level ${String(s.base)}${s.limit > 0 ? ` (lose ${String(s.limit)}% per level after)` : ''}`),
  135: custom((s) => `Limit: ${s.base < 0 ? 'excludes' : 'only'} resist type ${String(Math.abs(s.base))}`),
  136: custom((s) => `Limit: ${s.base < 0 ? 'excludes' : 'only'} target type ${String(Math.abs(s.base))}`),
  137: custom((s) => `Limit: ${s.base < 0 ? 'excludes' : 'only'} spells with effect ${String(Math.abs(s.base))}`),
  138: custom((s) => `Limit: ${s.base === 0 ? 'detrimental' : 'beneficial'} spells only`),
  139: custom((s, n) => `Limit: ${s.base < 0 ? 'excludes' : 'only'} ${spellRef(Math.abs(s.base), n)}`),
  141: custom((s) => `Limit: ${s.base === 1 ? 'instant spells only' : 'excludes instant spells'}`),
  142: custom((s) => `Limit: spells of level ${String(s.base)} and up`),
  143: custom((s) => `Limit: cast time of at least ${String(s.base / 1000)}s`),
  167: stat('Pet Power'),
  159: stat('All Stats'),
  // SE_MeleeMitigation: a NEGATIVE base is less melee damage taken, a positive one more.
  168: custom((s) => `${s.base < 0 ? 'Decrease' : 'Increase'} melee damage taken by ${String(Math.abs(s.base))}%`),
  169: custom((s) => signed(s.base, `critical hit chance (${skillOf(s.limit)})`, '%')),
  171: stat('Crippling Blow chance', '%'),
  // SE_AllInstrumentMod: a percent modifier on every instrument type (spdat.h).
  179: custom((s) => `${s.base < 0 ? 'Decrease' : 'Increase'} all instrument modifiers by ${String(Math.abs(s.base))}%`),
  180: stat('chance to resist spells', '%'),
  181: stat('chance to resist fear', '%'),
  183: custom((s) => signed(s.base, `skill check chance (${skillOf(s.limit)})`, '%')),
  186: custom((s) => signed(s.base, `minimum damage (${skillOf(s.limit)})`, '%')),
  172: stat('chance to avoid melee', '%'),
  173: stat('Riposte chance', '%'),
  174: stat('Dodge chance', '%'),
  175: stat('Parry chance', '%'),
  176: stat('Dual Wield chance', '%'),
  177: stat('Double Attack chance', '%'),
  184: custom((s) => signed(s.base, `hit chance (${skillOf(s.limit)})`, '%')),
  185: custom((s) => signed(s.base, `${skillOf(s.limit)} damage`, '%')),
  189: stat('Endurance', '', true),
  190: stat('Max Endurance'),
  192: stat('Hate'),
  220: custom((s) => signed(s.base, `${skillOf(s.limit)} damage`)),
  226: flag('Allows bashing with a two-handed weapon'),
  227: custom((s) => `Reduce ${skillOf(s.limit)} timer by ${String(s.base)}s`),
  311: custom((s) => `Limit: ${s.base === 0 ? 'excludes combat skills' : 'combat skills only'}`),
  320: stat('Shield Block chance', '%'),
  323: custom((s, n) => `Add defensive proc: ${spellRef(s.base, n)}`),
  348: custom((s) => `Limit: spells costing at least ${String(s.base)} mana`),
  419: custom((s, n) => `Add melee proc: ${spellRef(s.base, n)}`),
  457: custom((s) => {
    const pool = s.limit === 1 ? 'mana' : s.limit === 2 ? 'endurance' : 'hitpoints'
    const cap = s.max > 0 ? ` (up to ${String(s.max)} per hit)` : ''
    return `Return ${String(s.base / 10)}% of this spell's damage as ${pool}${cap}`
  }),
  // Two SPAs new with the 2026-12-01 patch, past EQEmu's list, each used by one spell (Bloodbound,
  // Vigor Convert). Their meaning was read off the client's own description placeholders for those
  // spells, where `#1` names the slot's base, `$1` its max and `@1` its limit: 559 scales lifetap
  // damage by the base percent and cuts all other healing received to the max percent; 560 converts
  // base mana into limit endurance.
  559: custom((s) => `Lifetaps deal ${String(s.base)}% of normal damage; other healing you receive is reduced to ${String(s.max)}%`),
  560: custom((s) => `Convert ${String(s.base)} mana into ${String(s.limit)} endurance`)
}

/** Slots the file uses as empty filler: SPA 254, and SPA 10 (Charisma) with a zero magnitude. */
export function isBlankSlot(s: ClientEffectSlot): boolean {
  return s.spa === 254 || (s.spa === 10 && s.base === 0 && s.max === 0)
}

/** Spell ids a slot references, for the name lookup (procs). */
export function referencedSpellId(s: ClientEffectSlot): number | undefined {
  if (s.spa === 139) return Math.abs(s.base)
  return s.spa === 85 || s.spa === 323 || s.spa === 419 ? s.base : undefined
}

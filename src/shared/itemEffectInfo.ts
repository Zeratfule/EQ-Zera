// itemEffectInfo.ts — WHAT AN ITEM'S EFFECT LINE DOES, in plain terms (owner, 2026-12-01: "all
// effects should have mouseover tooltips that tell you what that effect does").
//
// Two jobs, both pure:
//
//   1. WHICH SPELL IS BEHIND THE LINE. An item's `Combat Effect: Oathbreaker's Curse` names a row
//      of the committed spell catalog (spells.json) by its exact title most of the time (94% of the
//      1,762 effect lines in the 2026-11 item corpus, case-folded). The misses are mostly the wiki
//      writing the cast level INTO the effect text (`Healing  as Level 30`, `Frost Strike  at lvl 5`,
//      `Allure of Death  req. level 20`) or stray punctuation (`Whirl Bolt  -`, `Lightning_Call`).
//      `effectSpellCandidates` returns the spellings worth asking for, most literal first; the
//      caller asks its catalog for each in turn and takes the first that answers. Nothing fuzzy:
//      a name either IS a catalog title after these mechanical clean-ups or it is unknown.
//
//   2. WHAT THE SOCKET MEANS. "Combat Effect" is a fact about how the spell gets cast (it can fire
//      when you hit with the weapon); "Worn Effect" says it is always on while equipped. Those
//      sentences describe the game's mechanics, not this item, so they are safe to state for every
//      line. The rest of `itemEffectFacts` is read off the line's own parenthetical (casting time,
//      cooldown, proc-rate modifier, level requirement) and is absent when the page said nothing.
//
// LAW 1 (never invent): the description itself is the spell page's own effect list, verbatim, and
// a page whose effect list is a placeholder (`NYF`, the wiki's "not yet filled") counts as having
// none. The UI then says "No description known for <name>" rather than guessing.

import type { ItemEffect, ItemEffectKind } from './itemStats'

/** `as Level 45`, `at lvl 5`, `Level 51`, `req. level 20`, `at Level ?` — trailing, any spacing. */
const LEVEL_TAIL = /\s+(?:(?:as|at)\s+)?(req\.?\s+)?(?:level|lvl)\.?\s*(\d+|\?)\s*$/i
/** Stray trailing marks the wiki leaves after the name: `  -`, `  ?`, a comma. */
const TRAILING_MARKS = /[\s\-?,;:]+$/

/**
 * The level the effect text itself states, and what kind: `Healing  as Level 30` is the level the
 * spell is CAST at (30), `Allure of Death  req. level 20` is the level you need to use it.
 * Undefined when the text states none, or states `?`.
 */
export function effectNameLevel(name: string): { level: number; kind: 'cast' | 'req' } | undefined {
  const m = LEVEL_TAIL.exec(name.trim())
  if (!m || m[2] === '?') return undefined
  return { level: Number(m[2]), kind: m[1] ? 'req' : 'cast' }
}

/** The effect name with the cast-level tail and stray marks removed, underscores as spaces. */
export function effectSpellName(name: string): string {
  return name
    .replace(/_/g, ' ')
    .trim()
    .replace(LEVEL_TAIL, '')
    .replace(TRAILING_MARKS, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Every spelling worth asking the spell catalog for, most literal first, de-duplicated
 * case-insensitively. `Illusion: Half-Elf` and `Illusion Troll` are the one family where the
 * wiki writes the same spell two ways, so each is also tried in the other's form.
 */
export function effectSpellCandidates(name: string): string[] {
  const raw = name.trim()
  const clean = effectSpellName(raw)
  const out: string[] = []
  const add = (s: string): void => {
    const t = s.trim()
    if (t !== '' && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t)
  }
  add(raw)
  add(clean)
  const illusion = /^illusion:?\s+(.+)$/i.exec(clean)
  if (illusion) {
    add(`Illusion: ${illusion[1]}`)
    add(`Illusion ${illusion[1]}`)
  }
  return out
}

/**
 * The first candidate the catalog knows, or undefined. `has` answers "is this an exact
 * (case-folded) catalog title"; the renderer asks main instead, through the same candidate list.
 */
export function resolveEffectSpell(name: string, has: (candidate: string) => boolean): string | undefined {
  return effectSpellCandidates(name).find(has)
}

/** A spell page's effect list with the wiki's placeholders dropped (`NYF`, empty lines). */
export function knownSpellEffectLines(lines: readonly string[] | undefined): string[] {
  return (lines ?? []).map((l) => l.trim()).filter((l) => l !== '' && !/^(?:nyf|tbd|unknown)$/i.test(l))
}

/** What each socket means, as a mechanic of the game. `effect` is decided per line below. */
const SOCKET_MEANING: Record<Exclude<ItemEffectKind, 'effect'>, string> = {
  combat: 'Can fire on its own when you hit with this weapon.',
  proc: 'Can fire on its own when you hit with this weapon.',
  click: 'Cast it by right-clicking the item.',
  worn: 'Always active while the item is equipped.',
  focus: 'Improves your spells while the item is equipped.'
}

/** A bare `Effect:` line classified by its own parenthetical, the way the game window reads it. */
function bareEffectMeaning(detail: string): string | undefined {
  if (/\bcombat\b|\bproc\b/i.test(detail)) return SOCKET_MEANING.combat
  if (/\bworn\b/i.test(detail)) return SOCKET_MEANING.worn
  if (/casting time|clicky|must equip|any slot/i.test(detail)) return SOCKET_MEANING.click
  return undefined
}

/** How a clicky has to be held, when its parenthetical says. */
function clickRule(detail: string): string | undefined {
  if (/consumable/i.test(detail)) return 'Used up when you click it.'
  if (/charge/i.test(detail)) return 'Has a limited number of charges.'
  if (/must equip/i.test(detail)) return 'Must be equipped to click.'
  if (/any slot|can equip/i.test(detail)) return 'Can be clicked from any inventory slot.'
  return undefined
}

/** `Casting Time: 1.5` / `Instant` / `30 secs` as a reader-facing phrase. */
function castTime(detail: string): string | undefined {
  const m = /casting time:?\s*([^,]+)/i.exec(detail)
  if (!m) return undefined
  const v = m[1].trim()
  if (/^instant$/i.test(v)) return 'Casting time: instant'
  return /^\d+(?:\.\d+)?$/.test(v) ? `Casting time: ${v}s` : `Casting time: ${v}`
}

function cooldown(detail: string): string | undefined {
  const m = /(?:cooldown|recast time):?\s*(\d+)\s*(s\b|sec|seconds?)?/i.exec(detail)
  return m ? `Cooldown: ${m[1]}s` : undefined
}

function procRate(detail: string): string | undefined {
  const m = /\brate:?\s*([+-]?)(\d+)\s*%/i.exec(detail)
  return m ? `Proc rate ${m[1] === '-' ? '-' : '+'}${m[2]}%` : undefined
}

/** The level row: the parenthetical's `Req Level` first, else the level the name itself states. */
function levelFact(effect: ItemEffect): string | undefined {
  if (effect.reqLevel !== undefined) return `Requires level ${String(effect.reqLevel)}`
  const named = effectNameLevel(effect.name)
  if (named === undefined) return undefined
  return named.kind === 'req' ? `Requires level ${String(named.level)}` : `Casts at level ${String(named.level)}`
}

/**
 * The line's own facts, in reading order: what the socket means, then the clicky rule, level,
 * casting time, cooldown and proc-rate modifier, each only when stated. Never empty-string rows.
 */
export function itemEffectFacts(effect: ItemEffect): string[] {
  const detail = effect.detail ?? ''
  const meaning = effect.kind === 'effect' ? bareEffectMeaning(detail) : SOCKET_MEANING[effect.kind]
  const isClick = meaning === SOCKET_MEANING.click
  const facts = [
    meaning,
    isClick ? clickRule(detail) : undefined,
    levelFact(effect),
    castTime(detail),
    cooldown(detail),
    procRate(detail)
  ]
  return facts.filter((f): f is string => f !== undefined)
}

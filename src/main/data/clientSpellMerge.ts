/**
 * THE CLIENT-FILE SUPPLEMENT, MERGED INTO THE WIKI CATALOG AT RUNTIME (Rulers of Kunark prep,
 * 2026-12-03, owner ruling).
 *
 * The wiki has no page for any melee or hybrid level 51-60 discipline (checked 2026-12-03: every one
 * is MISSING on eqlwiki.com, and its single `Disciplines` page strikes them through). The player's
 * own `spells_us.txt` states them, so `src/main/resist/clientSpellEntries.ts` reads those rows off
 * the player's file on the resist worker, and THIS module joins them onto the committed wiki
 * catalog. Nothing derived from Daybreak's file is committed or shipped: no file on this machine,
 * or one this build does not recognise, and the supplement is simply empty.
 *
 * Pure: lists in, list out. The served side (`resist/clientSpellCatalog.ts`) owns the file, the
 * worker and the Kunark clock gate.
 *
 * THREE RULES, each one tested (tests/clientSpells.test.mts):
 *
 *   1. THE WIKI WINS ON PRESENCE. A client row whose canonical name the wiki already carries is
 *      dropped and reported (`supersededByWiki`): the day an editor writes the page, the page
 *      replaces our row, its prose and its messages included.
 *   2. EVERY CLIENT ROW SAYS SO. `source: 'client'` is stamped here, not trusted from the input, so
 *      a surface can label the row "from game file" and never pass it off as the wiki's.
 *   3. MECHANICAL OVERRIDES STATE WHAT THEY REPLACE. The client wins on numbers (cast time, target
 *      type) where a patch moved them under a stale wiki page; each override names the wiki value it
 *      replaces, applies only over exactly that value, reports `satisfied` when the wiki already
 *      says the new one, and `stale` when it says a third thing. A name the catalog does not carry
 *      is `absent`, not a failure: the renamed ports and Drain Touch have no wiki page today.
 */
import type { SpellEntry } from '../../shared/types'
import { kunarkIsOut } from '../../shared/kunarkLaunch'
import { currentSpellKey } from '../../shared/spellRenames'

/** The fields an override may set. Numbers and target text only: the wiki keeps its prose. */
export type ClientOverrideField = 'name' | 'castTimeMs' | 'recastMs' | 'targetType' | 'mana'

export interface ClientOverride {
  /** The catalog name the override targets, as the wiki spells it. */
  spell: string
  field: ClientOverrideField
  /** The wiki value being replaced. */
  from: string | number
  /** The player's client file's value. */
  to: string | number
}

/** What the player's file supplies: rows the wiki lacks, and the numbers a patch moved. */
export interface ClientSupplement {
  spells: SpellEntry[]
  overrides: ClientOverride[]
}

export const EMPTY_CLIENT_SUPPLEMENT: ClientSupplement = { spells: [], overrides: [] }

export interface ClientMergeReport {
  added: number
  supersededByWiki: string[]
  overridesApplied: string[]
  overridesSatisfied: string[]
  overridesAbsent: string[]
  overridesStale: { spell: string; field: ClientOverrideField; found: unknown }[]
}

const RANK_TAIL_RE = / (?:I|II|III|IV|V|VI|VII|VIII|IX|X)$/i
const canon = (n: string): string =>
  currentSpellKey(n.trim().replace(RANK_TAIL_RE, '').trim().toLowerCase())

function applyOverride(list: SpellEntry[], o: ClientOverride, report: ClientMergeReport): SpellEntry[] {
  const tag = `${o.spell}.${o.field}`
  // A rename that already happened leaves the row under its NEW name.
  const done = o.field === 'name' && list.some((s) => s.name === o.to)
  const idx = list.findIndex((s) => s.name === o.spell)
  if (idx < 0) {
    if (done) report.overridesSatisfied.push(tag)
    else report.overridesAbsent.push(tag)
    return list
  }
  const found = (list[idx] as unknown as Record<string, unknown>)[o.field]
  if (found === o.to) {
    report.overridesSatisfied.push(tag)
    return list
  }
  if (found !== o.from) {
    report.overridesStale.push({ spell: o.spell, field: o.field, found })
    return list
  }
  const out = list.slice()
  out[idx] = { ...list[idx], [o.field]: o.to }
  report.overridesApplied.push(tag)
  return out
}

/**
 * The wiki rows with the supplement merged in, appended after them in the supplement's order.
 * Rows already marked `source: 'client'` are stripped first, so a merge is idempotent. NEVER
 * MUTATES `wiki` (it is usually the ES-imported catalog, one shared object for the process).
 */
export function mergeClientSpells(
  wiki: readonly SpellEntry[],
  supplement: ClientSupplement
): { spells: SpellEntry[]; report: ClientMergeReport } {
  const report: ClientMergeReport = {
    added: 0,
    supersededByWiki: [],
    overridesApplied: [],
    overridesSatisfied: [],
    overridesAbsent: [],
    overridesStale: []
  }
  let out = wiki.filter((s) => s.source !== 'client')
  for (const o of supplement.overrides) out = applyOverride(out, o, report)
  const have = new Set(out.map((s) => canon(s.name)))
  for (const s of supplement.spells) {
    if (have.has(canon(s.name))) {
      report.supersededByWiki.push(s.name)
      continue
    }
    out.push({ ...s, source: 'client' })
    have.add(canon(s.name))
    report.added++
  }
  return { spells: out, report }
}

/**
 * THE KUNARK GATE (shared/kunarkLaunch.ts): the supplement is the 51-60 disciplines and the
 * patch's new spells, so before launch there is nothing on the server for it to describe and it is
 * withheld; from launch day it is served as is. The clock is passed in, so both sides are testable.
 */
export function gateClientSupplement<T extends ClientSupplement | null>(supplement: T, nowMs: number): T | null {
  return kunarkIsOut(nowMs) ? supplement : null
}

/** The supplement's row for a name the wiki does not carry, or undefined. */
export function clientRowFor(supplement: ClientSupplement, name: string): SpellEntry | undefined {
  const key = canon(name)
  const row = supplement.spells.find((s) => canon(s.name) === key)
  return row ? { ...row, source: 'client' } : undefined
}

/** One wiki entry with the supplement's overrides applied (the spell card's path). */
export function withClientOverrides(entry: SpellEntry, supplement: ClientSupplement): SpellEntry {
  const relevant = supplement.overrides.filter((o) => o.spell === entry.name)
  if (relevant.length === 0) return entry
  return mergeClientSpells([entry], { spells: [], overrides: relevant }).spells[0] ?? entry
}

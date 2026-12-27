// aaPotency.ts — what each rank of an AA actually gives, read out of the wiki description so the
// planner can say "Rank 2: 40% chance to resist charm" instead of making the player decode
// "20/40/60/80%". PURE and deterministic: one catalog entry in, a per-rank structure (or null) out;
// tests/aaPotency.test.mts runs it over the whole bundled catalog, pins the coverage, and compares
// every label and value against a committed snapshot so wording regressions surface.
//
// THE SHAPES IT READS, in the order it tries them:
//   1. a hand-curated override (shared/aaPotencyOverrides.ts) — it always wins, and says where its
//      values came from;
//   2. "Rank 1: … Rank 2: …" sections, one per rank → each rank's own text;
//   3. slash lists ("20/40/60/80%", "2.25% / 2.35% / 2.4%", "400/800/?", "one/two/three") whose
//      length EQUALS maxRank — "8/8" in Steadfast Will is a fraction, not a rank list. One longer
//      list is accepted only when the AA's own rank columns agree with its head (Banestrike's
//      "2/4/7/10%" over three ranks: the first maxRank values, pinned in the test);
//   3b. text scoped to some of the ranks ("Ranks 1–3: … by 2/5/10%. Rank 8: … by 25%.", the shape
//      the wiki uses since the 2026-12-15 caps) → the scope's list at its own ranks, a single-rank
//      scope's figure where it plainly names the same thing, and null for every rank in between.
//      Text with no scope but a list of three or more values SHORTER than the ranks ("5/10/15%" on a
//      4-rank Blood Rune) is the pre-patch text: ranks 1-3, the rest null;
//   4. "N per rank" / "N% chance (per rank)" → N × rank;
//   5. a granted AA's rank columns (`rankValues`), with the unit and label from the description.
// Anything else — a single rank, or a description that states one number for every rank — is
// null: the planner shows nothing new rather than invent a number. A parsed label that reads badly
// is corrected by AA_LABEL_OVERRIDES (label only; the parsed values stand).
//
// A "?" in the wiki is UNKNOWN and comes out as null, never 0. An override may list MORE ranks
// than the catalog's maxRank (Banestrike's wiki-only rank IV): `ranks` says how many are known.

import { aaKey, type AaCatalogEntry } from './aaCatalog'
import { AA_LABEL_OVERRIDES, AA_POTENCY_OVERRIDES, type AaLabelOverride, type AaPotencyOverride } from './aaPotencyOverrides'

/** One thing an AA improves, with its value at each rank. */
export interface AaEffect {
  /** what is written before the value: '+', '-', 'level ', or nothing */
  lead: string
  /** a few plain words naming what the value is ("chance to resist charm"); may be empty */
  label: string
  /** per rank (index 0 = rank 1), unit included; null = unknown */
  values: (string | null)[]
}

export type AaPotencyKind = 'override' | 'rankText' | 'list' | 'perRank' | 'granted'

export interface AaPotency {
  kind: AaPotencyKind
  effects: AaEffect[]
  /** how many ranks have values: maxRank, or more when an override lists ranks past it */
  ranks: number
  /** an override's where-from (plain English) and page; null when read from the catalog */
  source: { text: string; url: string | null } | null
  /** an override's extra line, else null */
  note: string | null
}

type Overrides = Readonly<Record<string, AaPotencyOverride>>
type LabelOverrides = Readonly<Record<string, readonly (AaLabelOverride | null)[]>>

const TOKEN = String.raw`(?:\d+(?:\.\d+)?%?|\?%?)`
const NUM_LIST = new RegExp(String.raw`(?<![\w.%/?])${TOKEN}(?:\s*\/\s*${TOKEN})+(?![\w/])`, 'g')
const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const WORD = NUMBER_WORDS.join('|')
const WORD_LIST = new RegExp(String.raw`\b(?:${WORD})(?:\/(?:${WORD}))+\b`, 'gi')
const UNIT_WORD = /^\s*(point\(s\)|points?|second\(s\)|seconds?|levels?|units?)(?!\w)/i
const PER_RANK = /(\d+(?:\.\d+)?)(%)?(\s+chance)?\s*(?:points?\s*)?(?:\(per rank\)|per rank)/i
const RANK_SECTION = /\bRank (\d+):\s*/g
const BEFORE_VERB = /\b(increases?|increased|increasing|reduces?|improves?|extends?|lowers?|mitigates?)\b/gi
const CLAUSE_END = /[.,;:()]| and (?=(?:increases|reduces|grants|improves|gives|lowers|additionally|complete|has|your|the)\b)/i
const TRAILING_STOP = new Set(['of', 'to', 'by', 'the', 'a', 'an', 'and', 'or', 'with', 'for', 'that', 'as', 'in', 'at', 'each', 'level'])
/** room for "mana cost of all beneficial spells that do not contain a heal component" */
const MAX_LABEL_WORDS = 14
/** asides and relative clauses that make a label long without making it clearer */
const ASIDE = /\([^)]*\)?|,? such as .*$| that have .*$| by \w+ing\b.*$| triggered by .*$| at each \d.*$/gi

function trimNumber(n: number): string {
  return String(Number(n.toFixed(4)))
}

/** Plain words: no leading article or "your", at most a few words, never ending on "of"/"to". */
function cleanLabel(text: string): string {
  const s = text
    .replace(ASIDE, '')
    .replace(/ what would otherwise be (?:a |an )?/i, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:the|a|an|you|your)\s+)+/i, '')
    .replace(/^amount of\s+/i, '')
  const words = s.split(' ').filter((w) => w !== '').slice(0, MAX_LABEL_WORDS)
  const bare = (w: string): string => w.toLowerCase().replace(/[,;]$/, '')
  while (words.length > 0 && TRAILING_STOP.has(bare(words[words.length - 1]))) words.pop()
  return words.join(' ').replace(/[,;]$/, '')
}

/** The label from the words right after a value, up to the end of its clause (or the next value). */
function afterLabel(desc: string, end: number, limit: number): string {
  let text = desc.slice(end, limit)
  const cut = CLAUSE_END.exec(text)
  if (cut) text = text.slice(0, cut.index)
  text = text.trim()
  if (/^(?:and|or)\b/i.test(text) && !/^(?:and|or) (?:lower|less)\b/i.test(text)) return ''
  return cleanLabel(text)
}

/** "increases your mana regeneration by N" → '+' and "mana regeneration". */
function beforeLabel(desc: string, start: number, floor: number): { lead: string; label: string } {
  let region = desc.slice(floor, start)
  const stop = Math.max(region.lastIndexOf('.'), region.lastIndexOf(';'), region.lastIndexOf(':'))
  if (stop >= 0) region = region.slice(stop + 1)
  const tail = /\s(by|to)\s*$/i.exec(region)
  const verbs = [...region.matchAll(BEFORE_VERB)]
  const verb = verbs.at(-1)
  if (!tail || verb === undefined) return { lead: '', label: '' }
  const label = cleanLabel(region.slice(verb.index + verb[0].length, tail.index))
  const less = /^(?:reduc|lower|mitigat)/i.test(verb[1])
  const lead = less ? '-' : tail[1].toLowerCase() === 'by' ? '+' : ''
  return { lead, label }
}

interface Found {
  start: number
  end: number
  raw: (string | null)[]
}

function unitOf(word: string | undefined): string {
  if (word === undefined) return ''
  if (/^second/i.test(word)) return ' sec'
  return /^unit/i.test(word) ? ' units' : ''
}

/** Label + lead for a value found at [start, end), with `floor`/`limit` bounding its clause. */
function labelFor(desc: string, f: Found, bounds: { floor: number; limit: number }): { lead: string; label: string; unit: string } {
  const unitMatch = UNIT_WORD.exec(desc.slice(f.end))
  const end = f.end + (unitMatch ? unitMatch[0].length : 0)
  const unit = unitOf(unitMatch?.[1])
  const level = /\blevel\s*$/i.test(desc.slice(bounds.floor, f.start))
  let after = afterLabel(desc, end, bounds.limit)
  if (bounds.limit < desc.length && /\blevel\s*$/i.test(desc.slice(end, bounds.limit))) after = cleanLabel(after.replace(/\blevel$/i, ''))
  if (after !== '') return { lead: level ? 'level ' : '', label: after, unit }
  const before = beforeLabel(desc, f.start, bounds.floor)
  return { lead: level ? 'level ' : before.lead, label: before.label, unit }
}

function rawToken(t: string, pct: boolean): string | null {
  const bare = t.replace('%', '').trim()
  if (bare === '?') return null
  return pct ? `${bare}%` : bare
}

/** Does a longer-than-maxRank list agree with the AA's own rank columns? (Banestrike) */
function agreesWithRankValues(entry: AaCatalogEntry, tokens: string[]): boolean {
  const rv = entry.rankValues
  if (rv?.length !== entry.maxRank) return false
  return rv.every((v, i) => parseFloat(v) === parseFloat(tokens[i]))
}

function findLists(entry: AaCatalogEntry): Found[] {
  const desc = entry.description
  const found: Found[] = []
  for (const m of desc.matchAll(NUM_LIST)) {
    const tokens = m[0].split('/').map((t) => t.trim())
    if (tokens.length !== entry.maxRank && !(tokens.length > entry.maxRank && agreesWithRankValues(entry, tokens))) continue
    if (/\brank\s*$/i.test(desc.slice(0, m.index))) continue // "Requires Critical Affliction rank 1/2/3"
    const pct = tokens.some((t) => t.includes('%'))
    found.push({ start: m.index, end: m.index + m[0].length, raw: tokens.slice(0, entry.maxRank).map((t) => rawToken(t, pct)) })
  }
  for (const m of desc.matchAll(WORD_LIST)) {
    const words = m[0].toLowerCase().split('/')
    if (words.length !== entry.maxRank) continue
    found.push({ start: m.index, end: m.index + m[0].length, raw: words.map((w) => String(NUMBER_WORDS.indexOf(w) + 1)) })
  }
  return found.sort((a, b) => a.start - b.start)
}

function effectsFrom(desc: string, found: Found[]): AaEffect[] {
  return found.map((f, i) => {
    const floor = i === 0 ? 0 : found[i - 1].end
    const limit = i + 1 < found.length ? found[i + 1].start : desc.length
    const l = labelFor(desc, f, { floor, limit })
    return { lead: l.lead, label: l.label, values: f.raw.map((r) => (r === null ? null : `${r}${l.unit}`)) }
  })
}

const SCOPE = /\bRanks? (\d+)(?:[–-](\d+))?:\s*/g
const SINGLE = /(?<![\w.%/])\d+(?:\.\d+)?%?(?![\w/%]|\.\d)/g

interface RankScope {
  from: number
  to: number
  text: string
}

function rankScopes(desc: string): RankScope[] {
  const marks = [...desc.matchAll(SCOPE)]
  return marks.map((m, i) => ({
    from: Number(m[1]),
    to: Number(m[2] ?? m[1]),
    text: desc.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : desc.length)
  }))
}

/** A one-rank scope's figures, each read as an effect of that single rank. */
function singleEffects(text: string): AaEffect[] {
  const found = [...text.matchAll(SINGLE)].map((m) => ({ start: m.index, end: m.index + m[0].length, raw: [m[0]] }))
  return effectsFrom(text, found.filter((f) => !/requires level\s*$/i.test(text.slice(0, f.start))))
}

/** The single-rank figure for `effect`: the one labelled the same, or the only one when both have one. */
function singleFor(effect: AaEffect, only: boolean, singles: AaEffect[]): string | null {
  const same = singles.filter((s) => s.label.toLowerCase() === effect.label.toLowerCase() && s.lead === effect.lead)
  const pct = (e: AaEffect): boolean => e.values.some((v) => v?.includes('%') ?? false)
  const pick = same.length > 0 ? same : only && singles.length === 1 ? singles : []
  return pick.length === 1 && pct(pick[0]) === pct(effect) ? pick[0].values[0] : null
}

/** The scope holding the list: the first "Ranks a–b:", else the unscoped text and its short list. */
function listScope(entry: AaCatalogEntry, scopes: RankScope[]): RankScope | null {
  const span = scopes.find((s) => s.to > s.from && s.to <= entry.maxRank)
  if (span !== undefined) return span
  const text = entry.description.split(SCOPE, 1)[0]
  const lengths = [...text.matchAll(NUM_LIST)].map((m) => m[0].split('/').length)
  const n = Math.max(0, ...lengths)
  return n >= 3 && n < entry.maxRank ? { from: 1, to: n, text } : null
}

/** "Ranks 1–3: … Rank 8: …": the listed ranks from their list, a lone rank where it matches. */
function scopedEffects(entry: AaCatalogEntry): AaEffect[] | null {
  const scopes = rankScopes(entry.description)
  const span = listScope(entry, scopes)
  if (span === null) return null
  const own = { ...entry, maxRank: span.to - span.from + 1, description: span.text, rankValues: undefined }
  const effects = effectsFrom(span.text, findLists(own))
  if (effects.length === 0) return null
  const singles = scopes.filter((s) => s.from === s.to && s.to <= entry.maxRank).map((s) => ({ at: s.from, effects: singleEffects(s.text) }))
  return effects.map((e) => {
    const values = Array.from({ length: entry.maxRank }, (_, i) => (i + 1 < span.from ? null : (e.values[i + 1 - span.from] ?? null)))
    for (const s of singles) values[s.at - 1] = singleFor(e, effects.length === 1, s.effects) ?? values[s.at - 1]
    return { ...e, values }
  })
}

function perRankEffect(entry: AaCatalogEntry): AaEffect | null {
  const desc = entry.description
  const m = PER_RANK.exec(desc)
  if (!m) return null
  const n = Number(m[1])
  const pct = m[2] === '%'
  const values = Array.from({ length: entry.maxRank }, (_, i) => `${trimNumber(n * (i + 1))}${pct ? '%' : ''}`)
  const chance = m[3] !== undefined
  const after = afterLabel(desc, m.index + m[0].length, desc.length)
  const before = beforeLabel(desc, m.index, 0)
  const label = chance ? cleanLabel(`chance ${after}`) : after !== '' ? after : before.label
  const lead = chance || after !== '' ? '' : before.lead
  return { lead, label, values }
}

/** A granted AA's rank columns: numeric ones take the description's unit and label. */
function grantedEffect(entry: AaCatalogEntry): AaEffect | null {
  const rv = entry.rankValues
  if (rv?.length !== entry.maxRank || entry.maxRank < 2) return null
  const nums = rv.map((v) => /^\+?(\d+(?:\.\d+)?)%?$/.exec(v.trim())?.[1] ?? null)
  const verbatim: AaEffect = { lead: '', label: '', values: [...rv] }
  if (nums.some((n) => n === null)) return verbatim
  const desc = entry.description
  const first = nums[0] ?? ''
  const at = new RegExp(String.raw`(?<![\w.])${first.replace('.', String.raw`\.`)}(%)?(?!\w|\.\d)`).exec(desc)
  if (!at) return verbatim
  const pct = at[1] === '%' || rv.some((v) => v.includes('%'))
  const raw = nums.map((n) => `${n ?? ''}${pct ? '%' : ''}`)
  return effectsFrom(desc, [{ start: at.index, end: at.index + at[0].length, raw }])[0]
}

function rankSections(entry: AaCatalogEntry): string[] | null {
  const desc = entry.description
  const marks = [...desc.matchAll(RANK_SECTION)]
  if (marks.length < 2 || marks.length !== entry.maxRank) return null
  if (marks.some((m, i) => Number(m[1]) !== i + 1)) return null
  return marks.map((m, i) => {
    const stop = i + 1 < marks.length ? marks[i + 1].index : desc.length
    return desc.slice(m.index + m[0].length, stop).trim().replace(/\.$/, '')
  })
}

function overrideFor(entry: AaCatalogEntry, overrides: Overrides): AaPotency | null {
  const o = overrides[aaKey(entry.name)] as AaPotencyOverride | undefined
  if (o === undefined || o.effects.length === 0) return null
  const ranks = o.effects[0].values.length
  // every effect lists the same ranks, at least the catalog's: a short or ragged row is a slip
  if (ranks < entry.maxRank || o.effects.some((e) => e.values.length !== ranks)) return null
  const effects = o.effects.map((e) => ({ lead: '', label: e.label, values: [...e.values] }))
  return { kind: 'override', ranks, source: { text: o.source, url: o.url }, note: o.note ?? null, effects }
}

/** What the description gives, and which shape it came from. */
function parse(entry: AaCatalogEntry): { kind: Exclude<AaPotencyKind, 'override'>; effects: AaEffect[] } | null {
  if (entry.maxRank < 2) return null
  const sections = rankSections(entry)
  if (sections) return { kind: 'rankText', effects: [{ lead: '', label: '', values: sections }] }
  const lists = findLists(entry)
  if (lists.length > 0) return { kind: 'list', effects: effectsFrom(entry.description, lists) }
  const scoped = scopedEffects(entry)
  if (scoped) return { kind: 'list', effects: scoped }
  const per = perRankEffect(entry)
  if (per) return { kind: 'perRank', effects: [per] }
  const granted = grantedEffect(entry)
  if (granted) return { kind: 'granted', effects: [granted] }
  return null
}

function relabel(effects: AaEffect[], fixes: readonly (AaLabelOverride | null)[] | undefined): AaEffect[] {
  if (fixes === undefined) return effects
  return effects.map((e, i) => {
    const fix = fixes[i] ?? null
    return fix === null ? e : { ...e, label: fix.label, lead: fix.lead ?? e.lead }
  })
}

/** What each rank of `entry` gives, or null when the catalog does not say. */
export function aaPotency(entry: AaCatalogEntry, overrides: Overrides = AA_POTENCY_OVERRIDES, labels: LabelOverrides = AA_LABEL_OVERRIDES): AaPotency | null {
  const o = overrideFor(entry, overrides)
  if (o) return o
  const p = parse(entry)
  if (!p) return null
  const effects = relabel(p.effects, labels[aaKey(entry.name)])
  return { kind: p.kind, ranks: entry.maxRank, source: null, note: null, effects }
}

/** One effect's value at `rank` (1-based) with its lead: "+40%", "level 53", "unknown". */
export function effectValueAt(effect: AaEffect, rank: number): string {
  const v = effect.values[rank - 1] ?? null
  if (v === null) return effect.lead === 'level ' ? 'level unknown' : 'unknown'
  return `${effect.lead}${v}`
}

/** One effect at `rank`, label included: "40% chance to resist charm". */
export function effectTextAt(effect: AaEffect, rank: number): string {
  const v = effectValueAt(effect, rank)
  return effect.label === '' ? v : `${v} ${effect.label}`
}

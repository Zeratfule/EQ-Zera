// aaPotency.ts — what each rank of an AA actually gives, read out of the wiki description so the
// planner can say "Rank 2: 40% chance to resist charm" instead of making the player decode
// "20/40/60/80%". PURE and deterministic: one catalog entry in, a per-rank structure (or null) out;
// tests/aaPotency.test.mts runs it over the whole bundled catalog and pins the coverage.
//
// THE SHAPES IT READS, in the order it tries them:
//   1. a hand-curated override (shared/aaPotencyOverrides.ts) — it always wins, and carries its URL;
//   2. "Rank 1: … Rank 2: …" sections, one per rank → each rank's own text;
//   3. slash lists ("20/40/60/80%", "2.25% / 2.35% / 2.4%", "400/800/?", "one/two/three") whose
//      length EQUALS maxRank — "8/8" in Steadfast Will is a fraction, not a rank list. One longer
//      list is accepted only when the AA's own rank columns agree with its head (Banestrike's
//      "2/4/7/10%" over three ranks: the first maxRank values, pinned in the test);
//   4. "N per rank" / "N% chance (per rank)" → N × rank;
//   5. a granted AA's rank columns (`rankValues`), with the unit and label from the description.
// Anything else — a single rank, or a description that states one number for every rank — is
// null: the planner shows nothing new rather than invent a number.
//
// A "?" in the wiki is UNKNOWN and comes out as null, never 0.

import { aaKey, type AaCatalogEntry } from './aaCatalog'
import { AA_POTENCY_OVERRIDES, type AaPotencyOverride } from './aaPotencyOverrides'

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
  /** an override's where-from (plain English) and page; null when read from the catalog */
  source: { text: string; url: string | null } | null
  /** an override's extra line, else null */
  note: string | null
}

/** A piece of the description that one effect was read from, and what to write there at a rank. */
interface Span {
  start: number
  end: number
  effect: AaEffect
  /** the text that replaces the span at each rank (descriptionAtRank) */
  raw: (string | null)[]
}

const TOKEN = String.raw`(?:\d+(?:\.\d+)?%?|\?%?)`
const NUM_LIST = new RegExp(String.raw`(?<![\w.%/?])${TOKEN}(?:\s*\/\s*${TOKEN})+(?![\w/])`, 'g')
const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const WORD = NUMBER_WORDS.join('|')
const WORD_LIST = new RegExp(String.raw`\b(?:${WORD})(?:\/(?:${WORD}))+\b`, 'gi')
const UNIT_WORD = /^\s*(point\(s\)|points?|second\(s\)|seconds?|levels?|units?)(?!\w)/i
const PER_RANK = /(\d+(?:\.\d+)?)(%)?(\s+chance)?\s*(points?\s*)?(?:\(per rank\)|per rank)/i
const RANK_SECTION = /\bRank (\d+):\s*/g
const BEFORE_VERB = /\b(increases?|increased|reduces?|improves?|extends?|lowers?|mitigates?)\b/gi
const CLAUSE_END = /[.,;:()]| and (?=(?:increases|reduces|grants|improves|gives|lowers|additionally|complete|has|your|the)\b)/i
const TRAILING_STOP = new Set(['of', 'to', 'by', 'the', 'a', 'an', 'and', 'or', 'with', 'for', 'that', 'as', 'in', 'at', 'each', 'level'])
const MAX_LABEL_WORDS = 10
/** a comma list ("strength, stamina, …, and charisma") gets room to finish */
const MAX_LIST_LABEL_WORDS = 12
/** asides and relative clauses that make a label long without making it clearer */
const ASIDE = /\([^)]*\)?|,? such as .*$| that have .*$| by \w+ing\b.*$| triggered by .*$/gi

function trimNumber(n: number): string {
  return String(Number(n.toFixed(4)))
}

/** Plain words: no "your", no leading article, at most a few words, never ending on "of"/"to". */
function cleanLabel(text: string): string {
  const s = text
    .replace(/\byour\s+/gi, '')
    .replace(ASIDE, '')
    .replace(/ what would otherwise be (?:a |an )?/i, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:the|a|an|you)\s+)+/i, '')
    .replace(/^amount of\s+/i, '')
  const cap = (s.match(/,/g) ?? []).length >= 2 ? MAX_LIST_LABEL_WORDS : MAX_LABEL_WORDS
  const words = s.split(' ').filter((w) => w !== '').slice(0, cap)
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
  pct: boolean
}

/** Label + lead for a value found at [start, end), with `floor`/`limit` bounding its clause. */
function labelFor(desc: string, f: Found, bounds: { floor: number; limit: number }): { lead: string; label: string; end: number; unit: string } {
  const unitMatch = UNIT_WORD.exec(desc.slice(f.end))
  const end = f.end + (unitMatch ? unitMatch[0].length : 0)
  const unit = unitMatch && /^second/i.test(unitMatch[1]) ? ' sec' : ''
  const level = /\blevel\s*$/i.test(desc.slice(bounds.floor, f.start))
  let after = afterLabel(desc, end, bounds.limit)
  if (bounds.limit < desc.length && /\blevel\s*$/i.test(desc.slice(end, bounds.limit))) after = cleanLabel(after.replace(/\blevel$/i, ''))
  if (after !== '') return { lead: level ? 'level ' : '', label: after, end, unit }
  const before = beforeLabel(desc, f.start, bounds.floor)
  return { lead: level ? 'level ' : before.lead, label: before.label, end, unit }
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
    found.push({ start: m.index, end: m.index + m[0].length, raw: tokens.slice(0, entry.maxRank).map((t) => rawToken(t, pct)), pct })
  }
  for (const m of desc.matchAll(WORD_LIST)) {
    const words = m[0].toLowerCase().split('/')
    if (words.length !== entry.maxRank) continue
    found.push({ start: m.index, end: m.index + m[0].length, raw: words.map((w) => String(NUMBER_WORDS.indexOf(w) + 1)), pct: false })
  }
  return found.sort((a, b) => a.start - b.start)
}

function spansFrom(desc: string, found: Found[]): Span[] {
  return found.map((f, i) => {
    const floor = i === 0 ? 0 : found[i - 1].end
    const limit = i + 1 < found.length ? found[i + 1].start : desc.length
    const l = labelFor(desc, f, { floor, limit })
    const values = f.raw.map((r) => (r === null ? null : `${r}${l.unit}`))
    return { start: f.start, end: f.end, raw: f.raw, effect: { lead: l.lead, label: l.label, values } }
  })
}

function perRankSpan(entry: AaCatalogEntry): Span | null {
  const desc = entry.description
  const m = PER_RANK.exec(desc)
  if (!m) return null
  const n = Number(m[1])
  const pct = m[2] === '%'
  const ranks = Array.from({ length: entry.maxRank }, (_, i) => `${trimNumber(n * (i + 1))}${pct ? '%' : ''}`)
  const end = m.index + m[0].length
  const chance = m[3] !== undefined
  const after = afterLabel(desc, end, desc.length)
  const before = beforeLabel(desc, m.index, 0)
  const label = chance ? cleanLabel(`chance ${after}`) : after !== '' ? after : before.label
  const lead = chance || after !== '' ? '' : before.lead
  const raw = ranks.map((r) => `${r}${chance ? ' chance' : ''}${m[4] ? ' points' : ''}`)
  return { start: m.index, end, raw, effect: { lead, label, values: ranks } }
}

/** A granted AA's rank columns: numeric ones take the description's unit and label. */
function grantedSpan(entry: AaCatalogEntry): Span | null {
  const rv = entry.rankValues
  if (rv?.length !== entry.maxRank || entry.maxRank < 2) return null
  const nums = rv.map((v) => /^\+?(\d+(?:\.\d+)?)%?$/.exec(v.trim())?.[1] ?? null)
  const verbatim: Span = { start: -1, end: -1, raw: rv, effect: { lead: '', label: '', values: rv } }
  if (nums.some((n) => n === null)) return verbatim
  const desc = entry.description
  const first = nums[0] ?? ''
  const at = new RegExp(String.raw`(?<![\w.])${first.replace('.', String.raw`\.`)}(%)?(?!\w|\.\d)`).exec(desc)
  if (!at) return verbatim
  const pct = at[1] === '%' || rv.some((v) => v.includes('%'))
  const raw = nums.map((n) => `${n ?? ''}${pct ? '%' : ''}`)
  const f: Found = { start: at.index, end: at.index + at[0].length, raw, pct }
  return spansFrom(desc, [f])[0]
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

function overrideFor(entry: AaCatalogEntry, overrides: Readonly<Record<string, AaPotencyOverride>>): AaPotency | null {
  const o = overrides[aaKey(entry.name)] as AaPotencyOverride | undefined
  if (o === undefined || o.effects.length === 0) return null
  if (o.effects.some((e) => e.values.length !== entry.maxRank)) return null
  return { kind: 'override', source: { text: o.source, url: o.url }, note: o.note ?? null, effects: o.effects.map((e) => ({ lead: '', label: e.label, values: [...e.values] })) }
}

/** The spans the description was read from, and which shape they came from. */
function parse(entry: AaCatalogEntry): { kind: Exclude<AaPotencyKind, 'override' | 'rankText'>; spans: Span[] } | null {
  if (entry.maxRank < 2) return null
  const lists = findLists(entry)
  if (lists.length > 0) return { kind: 'list', spans: spansFrom(entry.description, lists) }
  const per = perRankSpan(entry)
  if (per) return { kind: 'perRank', spans: [per] }
  const granted = grantedSpan(entry)
  if (granted) return { kind: 'granted', spans: [granted] }
  return null
}

/** What each rank of `entry` gives, or null when the catalog does not say. */
export function aaPotency(entry: AaCatalogEntry, overrides: Readonly<Record<string, AaPotencyOverride>> = AA_POTENCY_OVERRIDES): AaPotency | null {
  const o = overrideFor(entry, overrides)
  if (o) return o
  if (entry.maxRank < 2) return null
  const sections = rankSections(entry)
  if (sections) return { kind: 'rankText', source: null, note: null, effects: [{ lead: '', label: '', values: sections }] }
  const p = parse(entry)
  return p ? { kind: p.kind, source: null, note: null, effects: p.spans.map((s) => s.effect) } : null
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

/** The description as it reads at `rank`: every per-rank list collapsed to that rank's value. */
export function descriptionAtRank(entry: AaCatalogEntry, rank: number): string {
  const r = Math.min(Math.max(rank, 1), entry.maxRank)
  const sections = rankSections(entry)
  if (sections) return sections[r - 1]
  const p = parse(entry)
  if (!p) return entry.description
  let out = entry.description
  const spans = p.spans.filter((s) => s.start >= 0).sort((a, b) => b.start - a.start)
  for (const s of spans) out = out.slice(0, s.start) + (s.raw[r - 1] ?? '?') + out.slice(s.end)
  return out
}

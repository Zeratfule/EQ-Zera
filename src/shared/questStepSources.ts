// questStepSources.ts — where a quest item comes from when no mob drops it and no table puts it on
// the ground: the WALKTHROUGH says (quest guide wave, 2026-12-09).
//
// "Tell Merchant Tyslin in Northern Felwithe, at (107, -438), "Ozval sent me" to receive the
// Peerless Sapphire." No bestiary page drops the sapphire, but the step names the item AFTER a
// receiving cue ("to receive", "gives you", "obtain", "loot", ...), in the same sentence, so the step
// is the source and the NPC its sentence links is who gives it.
//
// A HAND-IN IS NOT A SOURCE. "Give the sapphire and gem setter to Retainer Ozval" names items being
// handed OVER, so the item must come after a cue, with no hand-over verb ("give", "hand", "turn in",
// "return", "deliver", "bring", "show", "combine") between the cue and the item: "Obtain the pouch,
// then hand the parchment to Anson" sources the pouch and not the parchment. "In exchange FOR x" is
// x being handed over; "x in exchange" is x being received, and so is "put the x in your bags".
//
// THE MOST USEFUL STEP WINS. A walkthrough often opens with a bare heading ("Obtain Stanos' Pouch")
// and says who and where later ("tell her 'I can help' to receive Stanos' Pouch"), so the earliest
// step that also names an NPC or a place is taken, else the earliest at all.
//
// PURE; tests/questGuide.test.mts drives the real catalog.

import type { ZoneShort } from './maps'
import type { QuestEntry } from './questTypes'
import type { QuestLocChip, QuestLocations } from './questLocations'
import { linksIn, npcZone, type NpcLookup } from './questLocZones'
import { isStaleLoc } from './questStaleLocs'

/** A step the walkthrough says hands the player the item. */
export interface StepSource {
  /** index into `quest.steps` */
  step: number
  /** the NPC that step's sentence links (the giver), when it links one */
  npc?: string
  /** that step's chips for the giver, else the step's own chips */
  chips: QuestLocChip[]
  /** the zone to group it under: a placed chip's, else the giver's one bestiary zone */
  zone?: { zone: ZoneShort; name: string }
}

const RECEIVE = /\b(?:to receive|receive[sd]?|you receive|obtain(?:s|ed)?|(?:give|gives|hand|hands|will give|will hand) you|reward(?:s|ed)? you(?: with)?|you(?:'ll| will)? get|be given|loot(?:s|ed)?|pickpocket(?:s|ed)?|purchase|buy)\b/gi
const HAND_OVER = /\b(?:give|gives|hand|hands|turn in|turn-in|return|deliver|bring|show|combine)\b(?! you\b)/i
const EXCHANGE_AFTER = /^[^.!?]*?\bin exchange\b(?!\s+for)/i
/** "put the Blessing of the Betrayer in your bags": the item was just handed to you. */
const INTO_BAGS = /^\s+(?:in|into) your (?:bags|inventory)\b/i
const MAX_CHIPS = 2

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Sentences of a step, with where each starts. */
function sentences(text: string): { s: string; at: number }[] {
  const out: { s: string; at: number }[] = []
  for (const m of text.matchAll(/[^.!?]+[.!?]*/g)) out.push({ s: m[0], at: m.index })
  return out
}

/** Does this sentence say the player RECEIVES `item` (not that they hand it over)? */
export function receivesItem(sentence: string, item: string): boolean {
  const at = sentence.search(new RegExp(`(?<![\\w'])${escape(item.trim())}(?![\\w'])`, 'i'))
  if (at < 0) return false
  const rest = sentence.slice(at + item.length)
  if (EXCHANGE_AFTER.test(rest) || INTO_BAGS.test(rest)) return true
  for (const m of sentence.matchAll(RECEIVE)) {
    const end = m.index + m[0].length
    if (end > at) break
    if (!HAND_OVER.test(sentence.slice(end, at))) return true
  }
  return false
}

interface Found {
  step: number
  sentence: string
}

/** Every step sentence that hands the player `item`, in step order (one per step). */
function receivingSentences(quest: QuestEntry, item: string): Found[] {
  const out: Found[] = []
  ;(quest.steps ?? []).forEach((text, step) => {
    const hit = sentences(text).find((x) => receivesItem(x.s, item))
    if (hit) out.push({ step, sentence: hit.s })
  })
  return out
}

/** The giver a sentence links: the NPC named before the item, else any NPC the sentence or step links once. */
function giverOf(quest: QuestEntry, f: Found, item: string, lookup: Pick<NpcLookup, 'npc'>): { name: string; page: string } | undefined {
  const links = quest.stepLinks?.[f.step] ?? []
  const npcs = (ls: typeof links): { name: string; page: string; at: number }[] =>
    ls.flatMap((l) => {
      const e = lookup.npc(l.page)
      return e === undefined ? [] : [{ name: l.label ?? e.name, page: e.page, at: f.sentence.toLowerCase().indexOf((l.label ?? l.page).toLowerCase()) }]
    })
  const inSentence = npcs(linksIn(f.sentence, links))
  const itemAt = f.sentence.toLowerCase().indexOf(item.toLowerCase())
  const before = inSentence.filter((n) => n.at >= 0 && n.at < itemAt)
  if (before.length > 0) return before[before.length - 1]
  // After the item only as "... from <NPC>" (a loot, a pickpocket): "hand you a note, which you are
  // to take to Ungdin" names who it goes TO.
  const from = inSentence.find((n) => n.at > itemAt && /\bfrom\b/i.test(f.sentence.slice(itemAt + item.length, n.at)))
  if (from) return from
  const elsewhere = npcs(links).filter((n) => !inSentence.some((s) => s.page === n.page))
  return elsewhere.length === 1 && inSentence.length === 0 ? elsewhere[0] : undefined
}

/** The step's chips that are not about someone the sentence names after the item (where it is taken TO). */
function neutralChips(stepChips: readonly QuestLocChip[], f: Found, item: string): QuestLocChip[] {
  const after = f.sentence.toLowerCase().slice(f.sentence.toLowerCase().indexOf(item.toLowerCase()) + item.length)
  return stepChips.filter((c) => c.name === undefined || !after.includes(c.name.toLowerCase()))
}

/** Build the source for one receiving sentence. */
function sourceOf(quest: QuestEntry, f: Found, item: string, ctx: { locs: QuestLocations; lookup: Pick<NpcLookup, 'npc'> }): StepSource {
  const giver = giverOf(quest, f, item, ctx.lookup)
  const stepChips = ctx.locs.steps[f.step] ?? []
  const mine = giver === undefined ? [] : stepChips.filter((c) => c.name === giver.name)
  const chips = (mine.length > 0 ? mine : neutralChips(stepChips, f, item)).slice(0, MAX_CHIPS)
  const out: StepSource = { step: f.step, chips }
  if (giver) out.npc = giver.name
  const zone = sourceZone(quest, chips, giver?.page, ctx.lookup)
  if (zone) out.zone = zone
  return out
}

/** A placed chip's zone (a reliable one first), else the giver's one bestiary zone. */
function sourceZone(quest: QuestEntry, chips: readonly QuestLocChip[], giver: string | undefined, lookup: Pick<NpcLookup, 'npc'>): StepSource['zone'] {
  const placed = chips.find((c) => c.zone !== undefined && !isStaleLoc(c, quest.startZone)) ?? chips.find((c) => c.zone !== undefined)
  if (placed?.zone !== undefined) return { zone: placed.zone, name: placed.zoneName ?? placed.zone }
  if (giver === undefined) return undefined
  const nz = npcZone(lookup.npc(giver), { page: giver }, quest)
  return nz.count <= 1 && nz.zone?.stem != null ? { zone: nz.zone.stem, name: nz.zone.name } : undefined
}

/** Where the walkthrough says the player gets `item`, or null when no step hands it over. */
export function stepSource(quest: QuestEntry, item: string, ctx: { locs: QuestLocations; lookup: Pick<NpcLookup, 'npc'> }): StepSource | null {
  const found = receivingSentences(quest, item)
  if (found.length === 0) return null
  const all = found.map((f) => sourceOf(quest, f, item, ctx))
  return all.find((s) => s.npc !== undefined || s.chips.length > 0) ?? all[0]
}

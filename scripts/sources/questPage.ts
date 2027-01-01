/**
 * PURE quest-page wikitext parser (no network) — the parsing half of
 * `scripts/scrape-quests.ts`. Kept in its own module so it can be unit-tested against
 * verbatim wikitext excerpts (tests/questPageParse.test.mts) without hitting the wiki.
 *
 * Shape of an eqlwiki quest page (probed 2026-08-02 against the live wiki):
 *
 *   {{Classic Era}}
 *   [[File:npc_beur_tenlah.png|frame|Beur Tenlah]]
 *   {| class="questTopTable"
 *   ! ''' Start Zone: '''
 *   | [[Freeport|East Freeport]]
 *   |-
 *   ! ''' Quest Giver: '''
 *   | [[Beur Tenlah]]
 *   |-  … Minimum Level / Classes / Related Zones / Related NPCs
 *   |}
 *
 *   == Reward ==
 *   <ul><li>  {{:Used Merchants Gloves}}   ← a `{{:Name}}` transclusion IS an item box
 *   </li></ul>
 *
 *   == Walkthrough ==
 *   …'''Bring him some [[Dwarven Ale]].'''…   ← turn-in items live in the prose
 *   {{YouGainExperience}}                     ← (or {{exp}}) exp reward marker
 *
 * The Walkthrough's links are a mix of items, NPCs and zones, so the caller supplies an
 * `isItem(title)` predicate (built from the wiki's item-page title set) — that filter is
 * what turns prose links into a trustworthy required-item list.
 */
import { gatherLines } from './questGather'
import type { QuestPoint, QuestStepLink, QuestStepLoc } from '../../src/shared/questTypes'
import { giverLocsOf, renderLocTemplates, stepLinksOf, stepLocsOf } from './questStepRefs'

/** The `{| class="questTopTable"` header block, verbatim label → value cells. */
export interface QuestTopTable {
  startZone?: string
  giver?: string
  minLevel?: number
  /** raw "Minimum Level" cell when it carries prose ("15 (lowest guard is 30)") */
  minLevelText?: string
  classes: string[]
  relatedZones: string[]
  relatedNpcs: string[]
  /** the giver's spot(s) a "Location" row states, /loc order — only the unambiguous ones */
  giverLocs: QuestPoint[]
  /** a "Reward" row's names — the page's reward even when its Reward section says nothing */
  tableRewards: string[]
  /** "Items Required" / "Related Items" rows' names (item-filtered by `parseQuestPage`) */
  tableItems: string[]
}

export interface ParsedQuestPage extends QuestTopTable {
  /** wiki page title (also the quest's display name) */
  page: string
  /** reward item names (transclusion boxes + item links inside the Reward section) */
  rewards: string[]
  /** item names referenced by the page body (turn-ins/collectibles), minus rewards */
  requiredItems: string[]
  /** page carries a {{YouGainExperience}} / {{exp}} marker */
  expReward: boolean
  /** the quest's steps, one plain-text line each (see `extractSteps`) */
  steps: string[]
  /** per step, its links (item links left out) — index-aligned with `steps` */
  stepLinks: QuestStepLink[][]
  /** per step, the coordinates it states — index-aligned with `steps` */
  stepLocs: QuestStepLoc[][]
  /** true when the page is a disambiguation hub, not a quest */
  disambiguation: boolean
  /** true when the page has a questTopTable header block */
  hasTopTable: boolean
}

const TOP_TABLE_RE = /\{\|[^\n]*questTopTable[^\n]*\n([\s\S]*?)\n\|\}/i
const NAMESPACED = /^(file|image|category|template|help|user|special|talk|media|mediawiki)\s*:/i

/** [[Page|Label]] → Label, [[Page]] → Page, then drop templates/html/quotes. */
export function stripMarkup(v: string): string {
  return v
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/'''?/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Every `[[Target]]` / `[[Target|Label]]` TARGET in `text` (namespaced links skipped). */
export function linkTargets(text: string): string[] {
  const out: string[] = []
  const re = /\[\[\s*([^\]|#<>{}]+?)\s*(?:\|[^\]]*)?\]\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const t = m[1].trim()
    if (!t || NAMESPACED.test(t)) continue
    out.push(t)
  }
  return out
}

/** Every line under a Reward(s) heading, its deeper sub-headings included, up to the next heading as shallow. */
function rewardTree(wikitext: string): string {
  const out: string[] = []
  let depth = 0
  for (const line of wikitext.split('\n')) {
    const h = HEADING_RE.exec(line)
    if (h && (depth === 0 || h[1].length <= depth)) depth = /^rewards?\b/i.test(h[2].trim()) ? h[1].length : 0
    else if (depth > 0) out.push(line)
  }
  return out.join('\n')
}

/** The pieces a `{{Gear Set|A|B|…}}` box lists, in order (its positional parameters). */
export function gearSetPieces(text: string): string[] {
  return [...text.matchAll(/\{\{\s*gear set\s*((?:\|[^{}|]*)*)\}\}/gi)].flatMap((m) =>
    m[1]
      .split('|')
      .map((p) => p.trim())
      .filter((p) => p !== '' && !p.includes('='))
  )
}

/** Every `{{:Page}}` main-namespace transclusion target — on quest pages these are item boxes. */
export function transclusionTargets(text: string): string[] {
  const out: string[] = []
  const re = /\{\{:\s*([^}|\n]+?)\s*(?:\|[^}]*)?\}\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const t = m[1].trim()
    if (t && !NAMESPACED.test(t)) out.push(t)
  }
  return out
}

/** Case-insensitive de-dupe that keeps first-seen order and spelling. */
export function dedupe(names: Iterable<string>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const n of names) {
    const k = n.toLowerCase().replace(/\s+/g, ' ').trim()
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(n.replace(/\s+/g, ' ').trim())
  }
  return out
}

/** Split a table cell into names: prefer link labels, else comma-separated plain text. */
function cellList(raw: string): string[] {
  const links = [...raw.matchAll(/\[\[\s*([^\]|#]+?)\s*(?:\|\s*([^\]]*?)\s*)?\]\]/g)].map((m) =>
    (m[2] || m[1]).trim()
  )
  const parts = links.length
    ? links
    : stripMarkup(raw)
        .split(/,|\band\b/)
        .map((s) => s.trim())
  return dedupe(parts.filter((s) => s && !/^none$/i.test(s) && !/^n\/?a$/i.test(s)))
}

function cellText(raw: string): string | undefined {
  const s = stripMarkup(raw)
  if (!s || /^none$/i.test(s) || /^n\/?a$/i.test(s)) return undefined
  return s
}

/**
 * Parse the `questTopTable` header block into its labelled fields. Rows are
 * `! ''' Label: '''` followed by `| value` lines (a value may span several lines).
 * Returns null when the page has no such table.
 */
/**
 * The table body's `! ''' Label: '''` / `| value` rows, as lowercased label → value. A label
 * that repeats within one row joins its values with ", "; `|-` (a new row) clears the label,
 * so a stray value line can never attach to the previous row's label.
 */
function topTableFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {}
  let label: string | null = null
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    if (line.startsWith('|-')) {
      label = null
      continue
    }
    if (line.startsWith('!')) {
      const key = stripMarkup(line.replace(/^!+/, ''))
        .replace(/:\s*$/, '')
        .trim()
        .toLowerCase()
      label = key || null
      continue
    }
    if (line.startsWith('|') && label) {
      const val = line.replace(/^\|+/, '').trim()
      fields[label] = fields[label] ? `${fields[label]}, ${val}` : val
    }
  }
  return fields
}

/**
 * The label words each field is read from: a label CONTAINING one of them, tried in this order.
 * Exported so the health gate (scripts/questHealth.mts) can tell a label this parser reads from
 * one it silently skips — "Starts In" was skipped until 2026-11, and 11 quests had no start zone.
 */
export const TOP_TABLE_LABELS = {
  startZone: ['start zone', 'starts in'],
  giver: ['quest giver', 'giver'],
  minLevel: ['minimum level', 'min level', 'level'],
  classes: ['classes', 'reward class'],
  relatedZones: ['related zones'],
  relatedNpcs: ['related npcs', 'related npc', 'related creatures'],
  // Read since the health gate's first run (2026-11-25), each on the page that writes it:
  /** "Location: 50% @ (1064, 2409)" (Direwolf Fur Cloak Quest, Granite Pebbles): the giver's spot */
  giverLoc: ['location'],
  /** "Reward: [[Intensify Death]]" (Keeper Rott's Pages, whose only reward it is) */
  reward: ['reward'],
  /** "Items Required" (Bozinite Pestle Quest), "Related Items" (Clurg's New Creation) */
  items: ['items required', 'related items', 'bring']
} as const

/** Every label the page's questTopTable gives a value, lowercased (none without the table). */
export function topTableLabels(wikitext: string): string[] {
  const m = TOP_TABLE_RE.exec(wikitext)
  return m ? Object.keys(topTableFields(m[1])) : []
}

export function parseTopTable(wikitext: string): QuestTopTable | null {
  const m = TOP_TABLE_RE.exec(wikitext)
  if (!m) return null
  const fields = topTableFields(m[1])

  /** First field whose label CONTAINS one of `wants`, in the order given; '' when none. */
  const pick = (wants: readonly string[]): string => {
    for (const want of wants) {
      for (const [k, v] of Object.entries(fields)) if (k.includes(want) && !(want === 'reward' && k === 'reward class')) return v
    }
    return ''
  }
  const minText = cellText(pick(TOP_TABLE_LABELS.minLevel))
  const minNum = minText ? Number(/(\d+)/.exec(minText)?.[1]) : NaN

  return {
    startZone: cellText(pick(TOP_TABLE_LABELS.startZone)),
    giver: cellText(pick(TOP_TABLE_LABELS.giver)),
    minLevel: Number.isFinite(minNum) ? minNum : undefined,
    minLevelText: minText && !/^\d+$/.test(minText) ? minText : undefined,
    classes: cellList(pick(TOP_TABLE_LABELS.classes)),
    relatedZones: cellList(pick(TOP_TABLE_LABELS.relatedZones)),
    relatedNpcs: cellList(pick(TOP_TABLE_LABELS.relatedNpcs)),
    giverLocs: giverLocsOf(stripMarkup(pick(TOP_TABLE_LABELS.giverLoc))),
    tableRewards: cellTargets(pick(TOP_TABLE_LABELS.reward)),
    // Each label on its own: a page could state both.
    tableItems: TOP_TABLE_LABELS.items.flatMap((label) => cellTargets(pick([label])))
  }
}

/** A cell's link TARGETS (the page names), else its comma-separated words. */
function cellTargets(raw: string): string[] {
  const links = linkTargets(raw)
  return links.length > 0 ? dedupe(links) : cellList(raw)
}

export interface WikiSection {
  heading: string
  text: string
}

/**
 * A heading line at ANY level, `= Walkthrough =` included: the quest pages written for the
 * Nektropos patch (2026-11) use level-1 headings, and reading only `==` and deeper left them
 * with no steps and no reward. Group 1 is the `=` run (the depth), group 2 the heading text.
 *
 * A TEMPLATE AFTER THE CLOSING `=` still leaves a heading (`== Checklist =={{CheckboxList}}`, 7 lines
 * on 5 cached pages, found by the health gate 2026-11-25): unseen, Harvester Quest's checklist read
 * as its Reward section and four turn-ins became rewards. The template opens the list below it;
 * dropping it with the heading costs nothing, the step reader drops it on its own line anyway.
 */
export const HEADING_RE = /^\s*(={1,6})\s*([^=\s][^=]*?)\s*={1,6}\s*(?:\{\{[^{}]*\}\}\s*)*$/

/** Split wikitext into its lead and `= Heading =` sections (any depth). */
export function splitSections(wikitext: string): { lead: string; sections: WikiSection[] } {
  const lines = wikitext.split('\n')
  const sections: WikiSection[] = []
  const lead: string[] = []
  let cur: WikiSection | null = null
  for (const line of lines) {
    const h = HEADING_RE.exec(line)
    if (h) {
      cur = { heading: h[2].trim(), text: '' }
      sections.push(cur)
      continue
    }
    if (cur) cur.text += line + '\n'
    else lead.push(line)
  }
  return { lead: lead.join('\n'), sections }
}

const REWARD_HEADING = /^rewards?\b/i
const EXP_MARKER = /\{\{\s*(yougainexperience|exp)\s*\}\}|you gain experience/i

// ---- steps -----------------------------------------------------------------------------------

/**
 * The headings a quest's steps live under, MOST CONDENSED FIRST. Measured over the 928 committed
 * pages (2026-09-06): 1 Quick List, 120 Checklist, 13 Short Walkthrough, 848 Walkthrough. The
 * first three are bullet lists a player can follow; a Walkthrough is prose with the NPC dialogue
 * pasted in, so it is the fallback and gets the dialogue stripped.
 */
export const STEP_HEADINGS: RegExp[] = [
  /quick list$/i,
  /checklist$|^checkbox$/i, // "Checklist", "High-level Checklist", "Checkbox" (Monk Shackle Quests' Stone stage)
  // "Summary": a {{CheckboxList}} of steps on the Nektropos-patch pages (2026-11), a bullet list
  // on the handful of older pages that have one. Never prose on any cached page.
  /^summary$/i,
  /^short walkthrough$/i,
  /^walkthrough$/i,
  /walkthrough/i // "Walkthrough with Dialogue", "Long Walkthrough with Dialogue"
]
/**
 * Pages with NONE of those (40 of 928: "Obtaining the Orders" / "The War" / "Turn-In for the
 * 10th Ring" on the Coldain ring pages, route names on the Bard Mail page) get every section
 * that is not one of these — the sections that are never steps on any page.
 */
export const NOT_STEPS = /rewards?$|^notes?$|^related\b|^see also$|^dialogue$|^exp gain$|^references?( links?)?$|^external links?$|^guides?$|^videos?$/i

/** Wiki table syntax, in a section that is supposed to be a list. */
const TABLE_LINE = /^\s*(\{\||\|\}|\|-|\||!)/
/**
 * `:Vurgo says, '…'` (indented reply) or `Fajio says: …` — an NPC talking, not a step. An indent
 * that opens a BULLET (`:* Give …`, `::* Forage …`) is a nested list item, not dialogue: the
 * {{CheckboxList}} pages nest their sub-steps that way, and reading those as dialogue left the
 * epics (Druid, Rogue, Cleric) and Monk Shackle Quests with only their bold top-level lines.
 */
const NPC_DIALOGUE = /^\s*:(?![:\s]*[*#])|^[A-Z][\w'`. -]{0,40}\bsays?\b\s*:?\s*['"]/
/** The faction and exp lines the wiki pastes after every turn-in, and a bold `'''Faction'''` label heading them. */
const SIDE_EFFECT = /^\s*\*?\s*your faction standing with\b|you gain experience|^\s*'''\s*faction\s*:?\s*'''\s*:?\s*$/i
/**
 * A guard against a page that parses into nonsense, not a length a real guide may reach. It was 60,
 * then 100, and cut off the endings of the class epics and then of Claw of the Spiritual Elder.
 */
const MAX_STEPS = 200
const MAX_STEP_CHARS = 600

const ENTITIES: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&#039;': "'", '&lt;': '<', '&gt;': '>' }

/** A wikitext line → the plain step a player reads, or null when the line is not a step. */
function stepText(rawLine: string): string | null {
  if (!rawLine.trim() || TABLE_LINE.test(rawLine) || NPC_DIALOGUE.test(rawLine) || SIDE_EFFECT.test(rawLine)) return null
  if (/^\s*\[\[\s*(category|file|image)\s*:/i.test(rawLine)) return null
  const text = stripMarkup(
    // A `{{Loc|Zone|a, b}}` is rendered as its coordinate rather than dropped (questStepRefs.ts).
    renderLocTemplates(rawLine)
      .replace(/^\s*[*#;:]+\s*/, '') // bullet / numbering
      .replace(/\{\{:\s*([^}|\n]+?)\s*(?:\|[^}]*)?\}\}/g, '$1') // an item box IS the item's name
      // `{{Item Lore|Left Hand of Talon Southpaw}}` names WHICH of two same-named items a step means
      .replace(/\{\{\s*item lore\s*\|\s*([^{}|]+?)\s*\}\}/gi, '($1)')
  ).replace(/&[#\w]+;/g, (e) => ENTITIES[e] ?? ' ')
  const clean = text.replace(/\s+/g, ' ').trim()
  // A fragment of a multi-line template (`{{Itempage` on an item page filed under Quests) is
  // markup, not a step — stripMarkup only removes templates that close on the same line.
  if (clean.length < 3 || /\{\{|\}\}|\[\[|\]\]/.test(clean)) return null
  return clean.length > MAX_STEP_CHARS ? `${clean.slice(0, MAX_STEP_CHARS - 1).trimEnd()}…` : clean
}

/**
 * The wikitext under `heading` (any level), INCLUDING its sub-sections — a Walkthrough split
 * into `=== Quest Stage 1: ===` blocks is one walkthrough — up to the next heading at the same
 * level or shallower. Sub-headings come through as their own lines so the list keeps its shape.
 */
function sectionWithChildren(wikitext: string, heading: RegExp): string | null {
  let level = 0
  const out: string[] = []
  for (const line of wikitext.split('\n')) {
    const h = HEADING_RE.exec(line)
    if (!h) {
      if (level > 0) out.push(line)
      continue
    }
    const depth = h[1].length
    const text = h[2].trim()
    if (level === 0) {
      if (heading.test(text)) level = depth
      continue
    }
    if (depth <= level) break
    out.push(`${text.replace(/:\s*$/, '')}:`)
  }
  return level === 0 ? null : out.join('\n')
}

/**
 * The quest's steps: the first of `STEP_HEADINGS` that yields anything, as plain-text lines.
 * Comments, `<div class='facblock'>` blocks and `<ref>`s go first, since they span lines.
 */
export function extractSteps(wikitext: string): string[] {
  return extractStepLines(wikitext).map((l) => l.text)
}

/** One step: the text a player reads, and the wikitext line it came from (links and all). */
export interface StepLine {
  text: string
  /** the source line, verbatim — what `questStepRefs.ts` reads the links and coordinates from */
  raw: string
}

/**
 * `extractSteps` with each step's SOURCE LINE kept beside it, index for index. Same list, same
 * order; the raw line is what the per-step links and coordinates are read from, because the plain
 * text has already dropped every link target.
 */
export function extractStepLines(wikitext: string): StepLine[] {
  const body = wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<div[^>]*facblock[^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
  const toSteps = (section: string): StepLine[] => {
    const steps: StepLine[] = []
    for (const line of section.split('\n')) {
      const s = stepText(line)
      if (s !== null && s !== steps[steps.length - 1]?.text) steps.push({ text: s, raw: line })
    }
    // A sub-heading with nothing under it says nothing.
    while (steps.length > 0 && steps[steps.length - 1].text.endsWith(':')) steps.pop()
    return steps.slice(0, MAX_STEPS)
  }
  const staged = stagedSteps(body, toSteps)
  if (staged !== null) return staged
  let sawHeading = false
  for (const heading of STEP_HEADINGS) {
    const section = sectionWithChildren(body, heading)
    if (section === null) continue
    sawHeading = true
    const steps = toSteps(section)
    if (steps.length > 0) return steps
  }
  if (sawHeading) return []
  // No step heading at all: every section that is not a known non-step section, in page order.
  // A page with no headings (an item page filed under Category:Quests) yields nothing.
  const { sections } = splitSections(body)
  const rest = sections.filter((s) => !NOT_STEPS.test(s.heading)).map((s) => `${s.heading.replace(/:\s*$/, '')}:\n${s.text}`)
  return rest.length === 0 ? [] : toSteps(rest.join('\n'))
}

/**
 * A STAGED page: several quests on one page, each its own top-level section with its OWN step
 * heading underneath ("== Shackle Quest No. 3 (Rock) ==" / "=== Checklist ==="), and no step heading
 * at the top level. Reading only the first nested Checklist kept one stage of seven (Monk Shackle
 * Quests had 3 steps). Each stage contributes its heading, then its own steps: its best step
 * sub-section when it has one, else its own lines (NPC dialogue dropped as everywhere).
 * Null when the page is not staged, so the ordinary heading search runs.
 */
function stagedSteps(body: string, toSteps: (section: string) => StepLine[]): StepLine[] | null {
  const top = stagedDepth(body)
  if (top === null) return null
  const stages = sectionsAt(body, top).filter((s) => !NOT_STEPS.test(s.heading))
  if (stages.length < 2) return null
  const out: StepLine[] = []
  for (const s of stages) {
    const own = extractStepLines(s.text)
    const lines = own.length > 0 ? own : toSteps(s.text.replace(/^.*$/gm, (l) => (HEADING_RE.test(l) ? '' : l)))
    if (lines.length === 0) continue
    const label = `${s.heading.replace(/:\s*$/, '')}:`
    out.push({ text: label, raw: label }, ...lines)
  }
  return out.length === 0 ? null : out.slice(0, MAX_STEPS)
}

/** The top heading depth of a STAGED page (see `stagedSteps`), or null when the page is not staged. */
function stagedDepth(body: string): number | null {
  const heads = body.split('\n').flatMap((line) => {
    const h = HEADING_RE.exec(line)
    return h ? [{ depth: h[1].length, text: h[2].trim() }] : []
  })
  if (heads.length === 0) return null
  const top = Math.min(...heads.map((h) => h.depth))
  const isStep = (t: string): boolean => STEP_HEADINGS.some((re) => re.test(t))
  if (heads.some((h) => h.depth === top && isStep(h.text))) return null
  return heads.some((h) => h.depth > top && isStep(h.text)) ? top : null
}

/** The sections at heading depth `top`, each with every line under it (sub-headings included). */
function sectionsAt(body: string, top: number): { heading: string; text: string }[] {
  const out: { heading: string; lines: string[] }[] = []
  for (const line of body.split('\n')) {
    const h = HEADING_RE.exec(line)
    if (h?.[1].length === top) out.push({ heading: h[2].trim(), lines: [] })
    else out.at(-1)?.lines.push(line)
  }
  return out.map((s) => ({ heading: s.heading, text: s.lines.join('\n') }))
}

/** A page with no questTopTable: every header field empty. */
const NO_TOP_TABLE: QuestTopTable = { classes: [], relatedZones: [], relatedNpcs: [], giverLocs: [], tableRewards: [], tableItems: [] }

/** The page's reward items and its needed items (the rest of the page, rewards excluded). */
function pageItems(withoutTable: string, header: QuestTopTable, isItem: (title: string) => boolean): { rewards: string[]; requiredItems: string[] } {
  const { lead, sections } = splitSections(withoutTable)
  const headed = sections
    .filter((s) => REWARD_HEADING.test(s.heading))
    .map((s) => s.text)
    .join('\n')
  const rest = boldRewardBlocks([lead, ...sections.filter((s) => !REWARD_HEADING.test(s.heading)).map((s) => s.text)].join('\n'))
  const rewardText = [headed, rest.rewards].join('\n')
  const bodyText = rest.body

  // Rewards: a `{{:Name}}` box is always an item; a plain link only counts when the
  // title is a known item page (Reward sections also link factions, zones and coin).
  const rewards = dedupe([
    ...transclusionTargets(rewardText),
    ...linkTargets(rewardText).filter(isItem),
    // A {{Gear Set|piece|piece|…}} box (57 armor-quest pages) names its pieces; only item pages count.
    // Read under the Rewards heading's SUB-headings too: Dreadscale Armor splits its sets by smith.
    ...gearSetPieces(rewardTree(withoutTable)).filter(isItem),
    // A header "Reward" row says so outright, so it needs no item page (a spell quest's reward).
    ...header.tableRewards
  ])
  const rewardKeys = new Set(rewards.map((r) => r.toLowerCase()))

  // Required/turn-in items: item references anywhere OUTSIDE the Reward section. Unlike the
  // Reward section (which only ever holds item boxes), the body transcludes mob/zone boxes
  // too, so BOTH links and transclusions go through the item filter here.
  const requiredItems = dedupe([
    ...transclusionTargets(bodyText).filter(isItem),
    ...linkTargets(bodyText).filter(isItem),
    ...header.tableItems.filter(isItem)
  ]).filter((n) => !rewardKeys.has(n.toLowerCase()))
  return { rewards, requiredItems }
}

/** A line that is ONLY a bold label (`'''Reward'''`, `'''Collect:'''`); group 1 is the label. */
const BOLD_LABEL = /^\s*'''\s*([^'\n]{1,40}?)\s*:?\s*'''\s*:?\s*$/
/**
 * The lines under a bold `'''Reward'''` label, split from the rest. A page written part by part
 * ("== Part 1 - Patriarch Bracer ==", then `'''Collect'''` / `'''Reward'''` / `'''Faction'''` blocks:
 * Patriarch Armor Quest, Rulers of Kunark launch week) has no Reward HEADING, so its rewards read as
 * turn-ins. A block runs to the next bold label or heading.
 */
export function boldRewardBlocks(text: string): { rewards: string; body: string } {
  const rewards: string[] = []
  const body: string[] = []
  let inReward = false
  for (const line of text.split('\n')) {
    const label = BOLD_LABEL.exec(line)
    if (label !== null || HEADING_RE.test(line)) inReward = label !== null && REWARD_HEADING.test(label[1].trim())
    ;(inReward ? rewards : body).push(line)
  }
  return { rewards: rewards.join('\n'), body: body.join('\n') }
}

/**
 * Parse one quest page. `isItem(title)` decides whether a prose link names an item page
 * (built from the wiki's item-title set); without it every link would be kept, dragging
 * in NPCs and zones.
 */
export function parseQuestPage(
  page: string,
  wikitext: string,
  isItem: (title: string) => boolean = () => false
): ParsedQuestPage {
  const top = parseTopTable(wikitext)
  const header: QuestTopTable = top ?? NO_TOP_TABLE
  const withoutTable = wikitext.replace(TOP_TABLE_RE, '\n')
  const { rewards, requiredItems } = pageItems(withoutTable, header, isItem)
  const own = extractStepLines(withoutTable)
  // What to gather first, on the pages that keep it in a table above the checklist (questGather.ts).
  const stepLines = own.length > 0 ? [...gatherLines(withoutTable, stripMarkup), ...own].slice(0, MAX_STEPS) : own

  return {
    page,
    ...header,
    rewards,
    requiredItems,
    expReward: EXP_MARKER.test(wikitext),
    steps: stepLines.map((l) => l.text),
    stepLinks: stepLines.map((l) => stepLinksOf(l.raw, isItem)),
    stepLocs: stepLines.map((l) => stepLocsOf(l.raw, l.text)),
    disambiguation: /\{\{\s*disambig/i.test(wikitext),
    hasTopTable: top !== null
  }
}

/** A parse is "empty" when it yielded nothing worth committing (logged, never dropped silently). */
export function isEmptyParse(q: ParsedQuestPage): boolean {
  return (
    !q.hasTopTable &&
    q.rewards.length === 0 &&
    q.requiredItems.length === 0 &&
    !q.giver &&
    !q.startZone
  )
}

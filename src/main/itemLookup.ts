// itemLookup.ts — "what's this lore/quest item for" knowledge service (Task #53).
//
// Answers, for an item the player looted, whether it's a LORE item and which quests
// it's used in — the "you picked up a coin off the ground, what's it for" question.
// (Ground pickups don't log a line; this keys off the parsed `loot` family. See the
// acquisition-line sweep in the Task #53 notes — the loot family is the ONLY
// item-into-inventory line the log carries.)
//
// DESIGN (per AGENTS.md "Data sources & scrapers" + the Task #34 spell-DB precedent):
//   0. THE COMMITTED ITEM DATABASE IS THE PRIMARY SOURCE (`src/main/data/items.json`,
//      scripts/scrape-items.ts — every item page on the wiki, 11,288 of them, parsed by the
//      very same `parseItemWikitext` the live path below uses). It answers instantly,
//      offline, identically for every user, and it is what makes the wiki fallback a
//      fallback: the network is now touched only for an item whose page was created since
//      the last `npm run scrape:items`. A DB hit short-circuits everything after it — no
//      cache read, no request, and (see `lookupItem`) NO NEGATIVE CACHING, since negative
//      caching only ever describes keys the committed DB does not have.
//   1. LOCAL-FIRST. The scraped Plane of Sky dataset (posky.json) already knows every
//      Sky class-Test quest item + its quests + giver. Check it BEFORE any network so
//      a known Sky rune/claw/etc. answers INSTANTLY and offline. Its associations are
//      merged with any the wiki adds (deduped) — including into a DB hit, because posky
//      carries per-item island/giver detail the item page never states.
//   2. THE WIKI'S DAILY DATA FILE, now the FALLBACK (wikiData.ts): an item whose page is newer than
//      the shipped corpus. Local after the first fetch, so nothing here is cached a second time. It
//      replaced a live MediaWiki lookup on 2027-01-01, when the wiki closed its API to apps that do
//      not name their users.
//
// The PURE classification (wikitext → ItemKnowledge fields) is `parseItemWikitext`,
// unit-tested in tests/itemLookup.test.mts against verbatim real wikitext.

import { normalizeItemName, parseItemWikitext } from './itemLookupParse'
import { buildQuestItemIndex } from './questItemIndex'
import { buildItemDbIndex, itemKey, knowledgeFromDb, type ItemDbEntry, type ItemDbFile } from './itemsDb'
import { heldClickySpells as clickySpells } from './itemClickies'
import { wikiData } from './wikiData'
import type { HeldCounts, ItemKnowledge, ItemQuestUse, PoskyData, QuestData } from '../shared/types'

export { normalizeItemName, parseItemWikitext }
// The COMMITTED wiki item database — the PRIMARY source (see the design note above). Read from
// its file on first use (data/bundledJson.ts, perf plan M2), as is the quest catalog below.
import { bundledJson } from './data/bundledJson'
// The scraped Plane of Sky dataset is the local-first source. Imported directly so
// electron-vite INLINES it into the main bundle (same reason spells.json is imported,
// not readFileSync'd — a path-relative read misses it in out/main/ in production).
import poskyJson from '../renderer/src/data/eqlegends/posky.json'
// …and the scraped wiki QUEST CATALOG (scripts/scrape-quests.ts) is the second local
// source. Item pages only name a quest when their |relatedquests field was filled in, so
// classic turn-in items (Dwarven Ale, Guard Bracelet, …) read as quest-less from the item
// side; this catalog is built the other way round — from the quest pages themselves.

// ---- normalization ------------------------------------------------------------

/** The ONE canonical item key. Defined in itemsDb.ts so the committed DB, this cache and
 *  the scraper that writes the DB can never key items three different ways. */
const cacheKey = itemKey

// ---- the committed item database (PRIMARY source) ------------------------------
//
// WHERE THE 8.6 MB ACTUALLY LIVES, MEASURED (JOS-371) — read this before trying to make the corpus
// lazy from here, because from here it cannot be made lazy at all.
//
// The numbers, taken on the committed file: `items.json` is 8.75 MB on disk, costs 41.8 ms to
// JSON.parse, and retains a ~20.4 MB object graph for the life of the process. Against a launch
// whose `dataLoaded` mark lands at ~529 ms and whose `replayDone` lands at ~730 ms, with main's heap
// at ~71 MB after the fold, that graph is a real 29% of the heap and the parse is a real 24% of the
// 177 ms between `storeLoaded` and `dataLoaded`.
//
// AND THIS IS NOT THE ONLY READER. FIVE main-process modules read this exact corpus — this file,
// `ipc/characterSheet.ts`, `ipc/planner.ts`, `mobDropEra.ts` and `planner/wornFocusIndex.ts` —
// through data/bundledJson.ts, which parses it ONCE for all of them on first use. That was the
// FIVE-FILE change plus packaging change this note used to say was not worth making while a
// launch-time caller walked the whole corpus anyway; perf plan M2 (2026-12-03) made it, and the
// file now ships as `out/main/data/items.json` and is read from disk (bundledJsonFiles.ts says how
// the toolchain trap is avoided). The composition root warms it a few seconds after first paint.
//
// WHAT WAS DONE HERE INSTEAD, because it is what this file actually owns: the three DERIVED indexes
// below are built on first use rather than at module evaluation. They are 2.4 ms + 0.3 ms + 3.7 ms
// and 0.47 + 0.07 + 1.49 MB — modest, but every millisecond of it was being charged to
// `DATA_READY_MS` for a service that nothing asks anything of until the app is live.
//
// WHO ASKS DURING A FOLD: NOBODY, and that is checked rather than assumed. `lookupItem` reaches
// main through exactly two paths — `ipc/knowledge.ts`'s handler (a renderer click) and the
// eventFeed module's `probeLoot`, which is unreachable from a historical event because
// `EventFeedModule.onEvent` returns at `if (!live) return` before it. pipeline.ts injects
// `lookupItem` into the modules and says the same thing at the injection site, and it is DRIVEN
// rather than argued: `tests/eventFeedWindows.test.mts` case (A) replays two committed fixtures at
// `live:false` through the real module with a recording lookup double and asserts the double was
// never called. So a lazy index here is first built by a LIVE loot line or a user's click, never by
// the replay — nothing about the fold becomes async, and nothing it used to see goes missing.

let itemDbIndex: Map<string, ItemDbEntry> | null = null

/** The committed corpus keyed for lookup, built on first use. See the section header. */
function itemDb(): Map<string, ItemDbEntry> {
  itemDbIndex ??= buildItemDbIndex(bundledJson('items') as ItemDbFile)
  return itemDbIndex
}

/**
 * THE HELD-CLICKY CATALOG (JOS-438), bound to the committed DB here because this module already
 * imports it and pipeline.ts already imports THIS — so the feature adds no module edge to the main
 * bundle. That is not tidiness: giving itemClickies.ts its own items.json import and reaching it
 * from session.ts/pipeline.ts broke JOS-431's inventory watcher, measured, with the function never
 * called. itemClickies.ts carries the bisect. The derivation is pure and lives there; this is the
 * binding and nothing else.
 */
export function heldClickySpells(counts: HeldCounts): ReadonlySet<string> {
  return clickySpells((bundledJson('items') as ItemDbFile).items, counts)
}

/** Every effect name the committed corpus prints on an item, for the client-file fallback. */
export function itemEffectNames(): string[] {
  const names = new Set<string>()
  for (const e of Object.values((bundledJson('items') as ItemDbFile).items)) {
    for (const fx of e.stats?.effects ?? []) names.add(fx.name)
  }
  return [...names]
}

/**
 * The committed DB's answer for a key, already in `ItemKnowledge` shape (the record IS those
 * fields — see itemsDb.ts), or null when the corpus doesn't have this item. `name` is
 * overridden with what the CALLER asked for: every other path returns the requested display
 * name, and a DB hit must not be the one answer that renames the player's item.
 */
function dbKnowledge(key: string, display: string): Omit<ItemKnowledge, 'cached'> | null {
  const entry = itemDb().get(key)
  return entry ? { ...knowledgeFromDb(entry), name: display } : null
}

// ---- local (posky) cross-ref --------------------------------------------------

const posky = poskyJson as unknown as PoskyData

/**
 * Index the Plane of Sky dataset by normalized item name → the quests that require it.
 * This is the offline, already-known answer for every Sky class-Test item (runes,
 * Sphinx Claw, Nebulous Sapphire, efreeti drops, …).
 *
 * BUILT ON FIRST USE (JOS-371), like the two indexes either side of it: it is only ever read by
 * `localKnowledge`, which is only ever read by a live lookup, so building it during main's module
 * evaluation charged `DATA_READY_MS` for an answer nothing had asked for yet.
 */
let poskyIndex: Map<string, ItemQuestUse[]> | null = null
function poskyByItem(): Map<string, ItemQuestUse[]> {
  if (poskyIndex) return poskyIndex
  const built = new Map<string, ItemQuestUse[]>()
  for (const q of posky.quests) {
    for (const it of q.items) {
      const key = cacheKey(it.name)
      const uses = built.get(key) ?? []
      // De-dupe by quest identity (className + name) — the same item appears under many quests.
      const quest = `${q.className} · ${q.name}`
      if (!uses.some((u) => u.quest === quest)) {
        uses.push({ quest, page: q.source, source: 'posky', giver: q.giver })
      }
      built.set(key, uses)
    }
  }
  poskyIndex = built
  return built
}

// ---- local (wiki quest catalog) cross-ref --------------------------------------

/**
 * Index the scraped quest catalog by normalized item name → the quests that use it, from
 * BOTH sides of a quest: its turn-in/collectible items (role 'required') and the items it
 * hands out (role 'reward'). This is the answer for every classic turn-in item whose own
 * wiki page never listed a quest.
 *
 * The builder itself is `questItemIndex.ts` — pure, so the golden test can exercise the
 * SHIPPED index (this module can't be imported outside Electron). It also attaches each
 * turn-in use's REWARD names, which is what lets the hover card answer "and what do I get".
 */
let questsIndex: ReturnType<typeof buildQuestItemIndex> | null = null
function questsByItem(): ReturnType<typeof buildQuestItemIndex> {
  questsIndex ??= buildQuestItemIndex(bundledJson('quests') as QuestData)
  return questsIndex
}

/** Quest identity for de-duping across sources: drop a "Class · " prefix + fold case. */
function questIdentity(s: string): string {
  return s
    .replace(/^[^·]*·\s*/, '')
    .replace(/[|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * Local-first answer: the Plane of Sky dataset FIRST (it carries per-item island/giver
 * detail), then the wiki quest catalog, deduped by quest identity. Null when neither
 * local source knows this item.
 */
export function localKnowledge(name: string): ItemQuestUse[] | null {
  const key = cacheKey(name)
  const posky = poskyByItem().get(key)
  const quests = questsByItem().get(key)
  if (!posky && !quests) return null
  const uses: ItemQuestUse[] = [...(posky ?? [])]
  for (const u of quests ?? []) {
    const nu = questIdentity(u.quest)
    if (!uses.some((x) => questIdentity(x.quest) === nu)) uses.push(u)
  }
  return uses
}

// ---- merge + public API -------------------------------------------------------

/** Merge the LOCAL associations (posky + quest catalog) into a knowledge record; local
 *  wins on identity, so the wiki's `|relatedquests` links only ADD quests we didn't know. */
function mergeLocal(base: Omit<ItemKnowledge, 'cached'>, local: ItemQuestUse[] | null): Omit<ItemKnowledge, 'cached'> {
  if (!local || local.length === 0) return base
  const uses = [...local]
  // Avoid listing the same quest twice. posky labels a quest "Class · Quest Name" where the
  // name often ALREADY carries the class ("Paladin · Paladin Test of Love"), while the wiki
  // link label is the bare "Paladin Test of Love". So compare with the class prefix stripped
  // (drop everything up to a "·") and de-dupe when one normalized name contains the other.
  const norm = questIdentity
  for (const u of base.questUses) {
    const nu = norm(u.quest)
    if (!uses.some((x) => { const nx = norm(x.quest); return nx === nu || nx.includes(nu) || nu.includes(nx) })) uses.push(u)
  }
  return { ...base, quest: true, questUses: uses }
}

/**
 * Look up an item's knowledge: the COMMITTED item DB (items.json), then the wiki's daily data file
 * (wikiData.ts). The local quest sources (posky + the quest catalog) are merged into whichever
 * answers, because they say something about the item's USES that no item page states.
 *
 * Never throws - with neither source it degrades to an offline record that still carries any
 * posky-local answer.
 */
export async function lookupItem(name: string): Promise<ItemKnowledge> {
  const key = cacheKey(name)
  const display = normalizeItemName(name)
  const local = localKnowledge(name)
  // `cached: true` throughout: this is knowledge already on this machine, not a page just read.
  const fromDb = dbKnowledge(key, display)
  if (fromDb) return { ...mergeLocal(fromDb, local), cached: true }

  const unknown = { name: display, lore: false, quest: (local?.length ?? 0) > 0, questUses: [] }
  const wiki = await wikiData()
  if (wiki === null) return { ...mergeLocal({ ...unknown, offline: true }, local), cached: false }
  const found = wiki.items[key]
  return { ...mergeLocal(found ? { ...found, name: display } : { ...unknown, notFound: true }, local), cached: true }
}

/** Fire-and-forget: have the wiki data on hand before the player asks about what they just looted. */
export function prefetchItem(name: string): void {
  if (!itemDb().has(cacheKey(name))) void wikiData()
}

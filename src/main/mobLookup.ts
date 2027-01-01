// mobLookup.ts — "what does this thing drop" knowledge service (Task #63).
//
// Answers, for a mob the player just `/con`ed, what it drops — the "I sized this up, is it
// worth killing" question. Keyed off the parsed `consider` family (main/log/parser.ts).
//
// DESIGN — deliberately the SAME architecture as itemLookup.ts (Task #53), field for field, so
// there is one shape of knowledge service in this tree and not two:
//   1. LOCAL-FIRST, three times over. The drop table is NOT fetched per mob in the normal case.
//      a) The scraped MOB CATALOG (`mobs.json`, scripts/scrape-mobs.ts) — the DEFINITIVE drop
//         source, and the one that answers a `/con` instantly and offline. The wiki's drop list
//         is what the mob can drop; it is static content, so it is scraped once and committed,
//         exactly as posky.json and quests.json are.
//      b) YOUR OWN loot history for that mob (`MobLootIndex`, mobLookupParse.ts). The loot
//         family carries the corpse's mob name in `source`, so the app knows what this mob has
//         actually handed YOU, with counts and a last-seen. This is CORROBORATION, not the drop
//         table: it annotates a listed drop with "and you've had 3", and only contributes names
//         of its own for items the page doesn't list (see the UI ordering rule below).
//      c) The scraped wiki QUEST CATALOG's `relatedNpcs` (quests.json), which ties 1,121
//         distinct NPC names to the quests that mention them — so a quest-relevant mob says so
//         with no network at all.
//   2. THE WIKI'S DAILY DATA FILE, now the FALLBACK (wikiData.ts), for a mob the catalog does not
//      have - and FIRST for a raid target, whose shipped page is often classic EverQuest's. It
//      replaced a live MediaWiki lookup on 2027-01-01, when the wiki closed its API to apps that do
//      not name their users.
//
// UI ORDERING (stated here because it is a claim about AUTHORITY, not a layout preference):
// every surface leads with the wiki drop table and annotates it with your counts; items only
// your history has follow as a clearly-labeled secondary list.
//
// HONESTY (law 1): every field of a MobKnowledge is present only because a source stated it. A
// mob with no wiki page comes back `notFound` with whatever the two local sources knew — never
// a synthesized drop list, never a guessed level.
//
// The PURE half (wikitext → facts, the own-loot index, the name key) is mobLookupParse.ts,
// unit-tested against verbatim real wikitext in tests/considerWindows.test.mts.

import { MobLootIndex, mobKey, parseMobWikitext } from './mobLookupParse'
import { annotateDropEras } from './mobDropEra'
import { knowledgeFromCatalog, localMobEntry, mergeLocalKnowledge } from './mobLookupLocal'
import { type MobIdentity, raidTargetNamed, resolveMobIdentity } from './mobAliases'
import { wikiData } from './wikiData'
import { pickWikiMob } from './wikiDataExtract'
import type { MobKnowledge, RaidTarget } from '../shared/types'

export { MobLootIndex, mobKey, parseMobWikitext }

// ---- LOCAL 1: the shared own-loot index ---------------------------------------
//
// ONE instance for the whole process: the ConsiderModule folds every loot event into it (it is
// character-scoped + epoch-scoped and reset alongside the other module state), and `lookupMob`
// reads it, so the IPC hover card and the module's own enrichment can never disagree.
export const ownLoot = new MobLootIndex()

// ---- LOCAL 1 + 2: the COMMITTED datasets ---------------------------------------
//
// The mob catalog (definitive drop table) and the quest catalog's relatedNpcs cross-ref both
// live in mobLookupLocal.ts — electron-free, so tests can drive the SHIPPED indexes directly.
// Re-exported here so this module stays the one door callers knock on.
export { localMobEntry, localMobQuests, mobCatalogSize } from './mobLookupLocal'

// ---- merge + public API -------------------------------------------------------

/**
 * The LOCAL merge, bound to this process's shared own-loot index. The logic itself lives in
 * mobLookupLocal.ts so the node test runner can drive it (see `mergeLocalKnowledge`).
 *
 * AND THE ERA ANNOTATION (JOS-377), which is here because this is the CONFLUENCE: every exit
 * from `lookupMob` returns through this one function, so both knowledge paths the ticket names are
 * annotated by one call site instead of two that can drift.
 */
function mergeLocal(base: MobKnowledge, id: MobIdentity): MobKnowledge {
  return annotateDropEras(mergeLocalKnowledge(base, id, ownLoot))
}

/** How long a raid page that the catalog can already draw waits for the wiki's newer one. */
const RAID_PATIENCE_MS = 4_000

/**
 * Look up a mob's drop knowledge: the committed catalog, then the wiki's daily data file. A raid
 * target asks the wiki first, and waits for it only briefly when the catalog has an answer. NEVER
 * throws - with neither source it degrades to an offline record that still carries whatever the
 * local sources knew.
 *
 * THE ALIAS BOUNDARY IS HERE AND NOWHERE ELSE (JOS-142). Every surface that shows mob knowledge
 * — the boss card, the mob page, the Overview current-mob card, the overlay hover card, the
 * consider ring's enrichment — arrives through this one function, so resolving the identity on
 * the way in fixes both halves of the divergence at once: the ROSTER spelling now finds loot
 * filed under the LOG spelling, and the LOG spelling now finds the catalog page filed under the
 * ROSTER spelling. `display` is untouched throughout and is what the record reports as its
 * `name`, so the page still reads back exactly what the log said (world-model law 2).
 */
export async function lookupMob(name: string): Promise<MobKnowledge> {
  const display = name.trim()
  const id = resolveMobIdentity(display)
  // What the CATALOG and the WIKI are asked. Identical to `display` for every mob the roster does
  // not spell two ways, which is all of them but two.
  const entry = localMobEntry(id.canonical)
  const catalog = entry ? knowledgeFromCatalog(display, entry) : null
  const target = raidTargetNamed(id.canonical)
  const known = catalog && !target ? catalog : await wikiKnowledge(display, id.canonical, catalog, target)
  return mergeLocal(known, id)
}

/** The wiki's answer, for a mob the catalog lacks or a raid target whose catalog page may be old. */
async function wikiKnowledge(
  display: string,
  ask: string,
  catalog: MobKnowledge | null,
  target: RaidTarget | undefined
): Promise<MobKnowledge> {
  const wiki = catalog ? await Promise.race([wikiData(), patience()]) : await wikiData()
  const names = target?.encounter ? target.match : [ask]
  const found = wiki ? pickWikiMob(wiki, names, target !== undefined) : null
  if (found && (found.raid || !catalog)) {
    const { page, levelText, zone, dropsWiki } = found
    return { name: display, cached: true, page, levelText, zone, dropsWiki }
  }
  if (catalog) return catalog
  if (wiki === null) return { name: display, cached: false, offline: true }
  return { name: display, cached: true, notFound: true }
}

function patience(): Promise<null> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(null), RAID_PATIENCE_MS).unref()
  })
}

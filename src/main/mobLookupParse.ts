// mobLookupParse.ts — the PURE half of "what does this mob drop" (Task #63).
//
// Split out from mobLookup.ts (which imports electron `app` for the userData cache) exactly the
// way itemLookupParse.ts is split from itemLookup.ts, so the wikitext classification and the
// own-loot index are importable in the node test runner with NO electron dependency. Unit-tested
// in tests/considerWindows.test.mts against VERBATIM real wikitext.
//
// ===========================================================================
// THE MOB PAGE, as it actually is (fetched read-only from eqlwiki.com on 2026-08-03:
// "A zol ghoul knight", "A Froglok Gaz Knight", "Baron Telyx V`Zher", "The Tenderizer",
// "A giant rat", "A hill giant", "An ashenbone drake", "Key Master")
//
// Mob pages use {{Namedmobpage}} — the same `|field = value` grammar {{Itempage}} uses, so
// `templateField` is REUSED rather than re-implemented. Fields we read:
//   |name          = a zol ghoul knight        (the page's own spelling — the identity check)
//   |level         = 36-40 | 18 | 2 - 4 | 28   (a RANGE as often as a number → kept as TEXT)
//   |zone          = [[Lower Guk]] | Various
//   |known_loot    = an HTML <ul> of {{:Item}} transclusions (four shapes, below)
//   |related_quests = * [[Quest Page]] bullets, or the literal `* None`
//
// KNOWN_LOOT — FOUR verbatim shapes observed across those pages. The ONE invariant across all
// of them is the `{{:Item Name}}` transclusion; the list markup and the rarity annotation vary,
// so the parse keys off the transclusion and treats everything else as optional decoration:
//
//   (1) a zol ghoul knight / a froglok gaz knight — one <li> per line, rarity WORD + a drop-rate
//       span the wiki renders from its own DB:
//         <ul><li>  {{:Fine Steel Short Sword}}  <span class='drare'>(Uncommon)</span> <span class='ddb'>[Overall: 25.0%]</span>
//         </li><li> {{:Amber}}                   <span class='drare'>(Rare)</span> <span class='ddb'>[Overall: 5.5%]</span>
//   (2) Baron Telyx V`Zher — hand-written, NO spans at all, rarity in bare parentheses:
//         <li>{{:Pristine Studded Leather Tunic}} (Common)</li>
//         <li>{{:The Baron's Blade}} (Rare)</li>
//   (3) The Tenderizer — the rarity span is present but EMPTY (rarity simply unknown):
//         <li> {{:Kitchen Toolbelt}}          <span class='drare'></span>
//   (4) a giant rat — unclosed <li>s, rarity as a bare PERCENTAGE, and trailing prose inside
//       the field ("Does not drop coin."):
//           <li> {{:A Piece of Rat Fur}}   <span class='drare'>(18.4%)</span>
//
//   (5) since then (2026-10-18 cache: 317 pages link-only, 548 mixed) — plain `[[Item]]` /
//       `[[Item|label]]` LINKS in the same list markup, e.g. Tae Ew Archon:
//         <li>[[Rubicite Vambraces]] <span class="drare">(Rare)</span><br>…</li>
//         <li>Various [[Fine Steel Weapons]] <span class="drare">(Common)</span></li>
//       A link is read ONLY when the caller's item-corpus test says its target is an item page
//       (`MobLootOptions.isItem`); "Fine Steel Weapons" is a group page and is ignored.
//       A SCROLL is linked to its spell and labelled with the item, `[[Cripple|Spell: Cripple]]`,
//       so the drop is the LABEL's item page (`Spell: Cripple`), never the spell page.
//
// So `rarity` is whatever text the page put in parentheses right after the item, VERBATIM
// ("Uncommon", "Ultra Rare", "18.4%"), and absent when there was none. It is never mapped onto a
// scale of our own — the wiki uses at least two incompatible ones (law 1).
//
// NOT A DROP LIST: a MerchantPage (Key Master) has `|items_sold`, not `|known_loot`. Reading
// that as drops would claim a vendor's stock is loot, so nothing here looks at it — a merchant
// simply comes back with no `dropsWiki`.

import { templateField } from './itemLookupParse'
import { canonicalTitle } from './itemsDb'
import type { MobDrop, MobLoc, MobQuestUse, MobSeenDrop } from '../shared/types'
import { mobKey } from '../shared/mobKey'

/**
 * THE canonical mob key. It lives in `src/shared/mobKey.ts` since JOS-350 (unchanged behaviour,
 * new address) because the RENDERER needs the same fold to join anything by mob name — the seam
 * `features/overview/useCurrentMob.ts` had already named. Re-exported here so every main-side
 * `import { mobKey } from './mobLookupParse'` keeps working; the doc lives with the function.
 */
export { mobKey }

/**
 * Reduce a short field value to plain text. Used for `|name`, `|level` and `|zone`, which are
 * mostly plain but carry three kinds of markup on real pages:
 *   - `[[Page|Label]]` / `[[Page]]` wiki links   → the label   (`|zone = [[Lower Guk]]`)
 *   - `[https://… Label]` EXTERNAL links         → the label, or nothing when bare. 59 mob
 *     `|name` fields and 7 `|level` fields end in a bare archive.org citation link, e.g.
 *     `A Gnoll Scout[https://web.archive.org/…?id=2964]`. Dropping only `[[…]]` left the whole
 *     URL glued to the mob's NAME, which then keys the catalog under a name nothing can look
 *     up. (Found by the dataset-integrity test, not by reading pages.)
 *   - stray HTML tags                            → removed
 * Wiki links are handled BEFORE external links so `[[…]]` is never mistaken for `[…]`.
 */
export function unlink(value: string): string {
  return value
    .replace(/\[\[([^\]]+?)\]\]/g, (_m, inner: string) => {
      const pipe = inner.indexOf('|')
      return (pipe >= 0 ? inner.slice(pipe + 1) : inner).trim()
    })
    .replace(/\[(?:https?|ftp):\/\/\S*(?:\s+([^\]]*))?\]/gi, (_m, label?: string) => (label ?? '').trim())
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface MobLootOptions {
  /**
   * Is this wiki page title an ITEM PAGE in the committed item corpus? When given, a plain
   * `[[Item]]` / `[[Item|label]]` link in the loot field is read as a drop, but ONLY when this
   * says yes. Absent, only `{{:Item}}` transclusions are read (the pre-link behaviour). The test
   * is the caller's, so this module stays pure: the scraper and the live lookup both build it
   * with `corpusItemTest` over `src/main/data/items.json`.
   */
  isItem?: (title: string) => boolean
  /** Is this item page a spell SCROLL (`corpusScrollTest`)? Lets a scroll-labelled link whose
   *  label has no page of its own fall back to its target, only when the target is the scroll. */
  isScroll?: (title: string) => boolean
}

/**
 * A loot link LABELLED with a scroll's item name. The wiki writes a scroll drop as
 * `[[Cripple|Spell: Cripple]]`: the TARGET is the spell page, the LABEL is the item that drops.
 * Measured on the 2026-11-25 cache: 2,382 such labels, every one `Spell:` or `Song:`.
 */
const SCROLL_LABEL_RE = /^(?:Spell|Song)\s*:\s*\S/

/** The item a link names: its target page, or — for a scroll label — the scroll item. */
function linkItem(inner: string, opts: MobLootOptions & { isItem: (title: string) => boolean }): string | null {
  const title = linkTitle(inner)
  const pipe = inner.indexOf('|')
  const label = pipe >= 0 ? inner.slice(pipe + 1).trim() : ''
  if (!SCROLL_LABEL_RE.test(label)) return title && opts.isItem(title) ? title : null
  // The label decides: the target is a spell page, or (`Tears of Prexus`) an unrelated item.
  const scroll = canonicalTitle(label.replace(/^(\w+)\s*:\s*/, '$1: '))
  if (opts.isItem(scroll)) return scroll
  return title && opts.isScroll?.(title) === true ? title : null
}

/** One drop's anchor in the loot field: the item it names and where its markup sits. */
interface LootMark {
  item: string
  start: number
  end: number
}

/** A wiki link's TARGET as a canonical page title: no `:` prefix, no `#section`, then the
 *  MediaWiki title rules (`canonicalTitle`). The label after `|` is display text and never read. */
function linkTitle(inner: string): string {
  const pipe = inner.indexOf('|')
  const target = (pipe >= 0 ? inner.slice(0, pipe) : inner).replace(/^\s*:/, '')
  const hash = target.indexOf('#')
  return canonicalTitle(hash >= 0 ? target.slice(0, hash) : target)
}

/**
 * A loot "transclusion" that says the mob drops NOTHING, not an item called that. MEASURED on the
 * 2026-11-25 cache: 21 mob pages write their empty loot list as `<li> {{:None}}</li>` (Scabby,
 * Bizzzzt, Lord Ollix Everling, …), and each became a drop named "None". No item page has any of
 * these titles (items.json, same day); the rest of the set has 0 occurrences today and is the
 * same mistake waiting for the next refresh. A link never needs this: it counts only when it
 * reaches an item page (`linkItem`).
 */
const LOOT_PLACEHOLDER_RE = /^(?:none|nothing|unknown|n\/a|\?+)$/i

/**
 * Every drop anchor in the field, in page order: each `{{:Item}}` transclusion, plus each
 * `[[link]]` whose target `isItem` accepts.
 */
function lootMarks(block: string, opts: MobLootOptions | undefined): LootMark[] {
  const re = /\{\{:\s*([^}|]+?)\s*\}\}/g
  const marks: LootMark[] = []
  let m: RegExpExecArray | null
  // The transclusion target is a PAGE TITLE, and MediaWiki treats `_` and a space in a title as
  // the same character. Pages do write it both ways: on 2026-09-21 the wiki re-pasted the
  // Overseer of Air / the Hand of Veeshan loot lists as `{{:Brass_Knuckles}}` (Noble Dojorn
  // already said it that way), and the raw string then joined no item, so the 2026-10-07
  // rescrape left Brass Knuckles with no Sky dropper at all. Fold to the spaced form the item
  // catalog and the game both print.
  while ((m = re.exec(block)) !== null) {
    const item = m[1].replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
    if (!LOOT_PLACEHOLDER_RE.test(item)) marks.push({ item, start: m.index, end: re.lastIndex })
  }
  const isItem = opts?.isItem
  if (!isItem) return marks
  // THE LINK FORM. The wiki increasingly writes loot as `[[Item]]` / `[[Item|label]]` instead of
  // a transclusion (2026-10-18 cache: 317 mob pages list loot ONLY as links, 548 mix both, and
  // Tae Ew Archon lost every drop when its page was rewritten that way). But a loot field also
  // links group pages ("Fine Steel Weapons") and zones, so a link counts ONLY when it reaches an
  // item page; a scroll link reaches the page its LABEL names (`linkItem`). A link that reaches
  // none is ignored, never guessed.
  const linkRe = /\[\[([^\]]+?)\]\]/g
  while ((m = linkRe.exec(block)) !== null) {
    const item = linkItem(m[1], { ...opts, isItem })
    if (item) marks.push({ item, start: m.index, end: linkRe.lastIndex })
  }
  return marks.sort((a, b) => a.start - b.start)
}

/**
 * Parse a mob page's `|known_loot` field into drops. Anchored on the `{{:Item}}` transclusion
 * (the one invariant across the four original shapes) and, given `opts.isItem`, on an item-page
 * `[[link]]` (shape 5); the rarity is the FIRST parenthesized run that follows it, before the
 * next anchor — which covers the `<span class='drare'>` wrapper, the bare-parenthesis form and
 * the bare-percentage form alike, and yields nothing for the empty-span form.
 * `[Overall: 25.0%]` / `[3] 1x 55% (33%)` drop-rate spans sit AFTER the rarity and are
 * deliberately not read: they are square-bracketed DB dumps in three mutually incompatible
 * formats, and the rarity word is what a glanceable card wants. An item named twice (a link and
 * a transclusion of it, or either form repeated) is ONE drop, with the first-named rarity.
 */
export function parseMobLoot(block: string, opts?: MobLootOptions): MobDrop[] {
  const drops: MobDrop[] = []
  const seen = new Set<string>()
  const marks = lootMarks(block, opts)
  for (let i = 0; i < marks.length; i++) {
    const item = marks[i].item
    if (!item) continue
    // Look only as far as the NEXT anchor, so one item can never borrow another's rarity.
    const tail = block.slice(marks[i].end, i + 1 < marks.length ? marks[i + 1].end : undefined)
    // The rarity annotation, in any of its three spellings. `[^()]*` keeps it to a single
    // parenthesized run; the leading `[^[]*?` stops the scan at a `[Overall: …]` DB span.
    const r = /^[^([{]*?\(([^()]+)\)/.exec(tail.replace(/<\/?span[^>]*>/g, ''))
    const rarity = r ? r[1].trim() : undefined
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    drops.push(rarity ? { item, rarity } : { item })
  }
  return drops
}

/** `* [[Quest Page]]` bullets from `|related_quests`. The literal `* None` yields nothing. */
export function parseMobQuestLinks(block: string): MobQuestUse[] {
  const uses: MobQuestUse[] = []
  const re = /\[\[([^\]]+?)\]\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(block)) !== null) {
    const inner = m[1].trim()
    const pipe = inner.indexOf('|')
    const page = (pipe >= 0 ? inner.slice(0, pipe) : inner).trim()
    const label = (pipe >= 0 ? inner.slice(pipe + 1) : inner).trim()
    if (!label || /^none$/i.test(label)) continue
    if (!uses.some((u) => u.quest === label)) uses.push({ quest: label, page })
  }
  return uses
}

/**
 * `|location` — one or more SPAWN POINTS, in the page's own `/loc` order (see `MobLoc`).
 *
 * MEASURED across all 7,866 catalog pages (2026-08-04): 6,309 state numbers, and they do it in
 * these verbatim shapes, which is why the scan is shape-based rather than a single anchored
 * pattern:
 *
 *     (131, 342)                     2,349   the plain case
 *     60% @ (131, 342)               2,193   a spawn-point share, often repeated:
 *     50% @ (a, b), 50% @ (c, d)       182   …two, three, up to eight per page
 *     131, 342                         112   no parentheses at all
 *     @ (131, 342)                      79   the share elided
 *     (131, 342), (204, 88)             74   several points, no shares
 *     (131, 342, 4)                    120   with a height (all shapes combined)
 *     Basement 50% @ (a, b)             11   prose prefix
 *     50% @ (a, b) Level 2              22   prose suffix
 *     50% @ (a, b) at [[The Velium Keg]] No. 3 on map
 *
 * So: find every comma-separated NUMBER PAIR (optionally a triple, optionally parenthesised),
 * and attach the `NN%` that immediately precedes it when one does. Prose either side is ignored
 * rather than parsed — `Basement`/`Level 2`/`No. 3 on map` are notes for a human, and inventing
 * a floor from them would be exactly the silent inference law 1 forbids.
 *
 * WHAT IT REFUSES: everything with no comma-joined pair in it. `Various` (533 pages), `?` (273),
 * `''Need Info''` (79), `Wanders` (10) and `Droga Main` (11) yield nothing at all, and the
 * trailing `No. 3` of the last shape above is a lone number, so it cannot be mistaken for one
 * half of a coordinate.
 */
const LOC_RE =
  /(?:(\d{1,3})\s*%\s*@?\s*)?\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*(?:,\s*(-?\d+(?:\.\d+)?)\s*)?\)?/g

export function parseMobLocations(field: string): MobLoc[] {
  const out: MobLoc[] = []
  LOC_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = LOC_RE.exec(field)) !== null) {
    const ns = Number(m[2])
    const ew = Number(m[3])
    if (!Number.isFinite(ns) || !Number.isFinite(ew)) continue
    const z = m[4] === undefined ? undefined : Number(m[4])
    const pct = m[1] === undefined ? undefined : Number(m[1])
    out.push({
      ns,
      ew,
      ...(z !== undefined && Number.isFinite(z) ? { z } : {}),
      ...(pct !== undefined && Number.isFinite(pct) ? { pct } : {})
    })
  }
  return out
}

/** What a mob page states. Every field is optional — absent means "the page didn't say". */
export interface MobPageFacts {
  /** the page's own `|name` value, for the identity check on a non-exact search hit */
  pageName?: string
  levelText?: string
  zone?: string
  dropsWiki?: MobDrop[]
  quests?: MobQuestUse[]
  /** `|location`'s spawn points, in page order. Absent when it stated no numbers. */
  locations?: MobLoc[]
}

/**
 * Classify a mob page's wikitext. Pure — no network, no cache, no electron.
 * A page with no `|known_loot` field (a MerchantPage, a stub) yields no `dropsWiki` at all,
 * which is the honest answer: we did not read a drop list, so we do not have one.
 */
export function parseMobWikitext(wikitext: string, opts?: MobLootOptions): MobPageFacts {
  const out: MobPageFacts = {}
  const name = templateField(wikitext, 'name')
  if (name) out.pageName = unlink(name)
  const level = templateField(wikitext, 'level')
  if (level) {
    const t = unlink(level)
    if (t) out.levelText = t
  }
  const zone = templateField(wikitext, 'zone')
  if (zone) {
    // Two links with nothing between them are two zones, so they get the comma the page left out.
    const t = unlink(zone.replace(/\]\]\s*\[\[/g, ']], [['))
    if (t) out.zone = t
  }
  // `|common_loot` (527 pages, first seen 2027-01-01) is where the wiki moved the drops a mob shares
  // with its neighbours. On 30-odd pages it holds every drop and `|known_loot` is left empty.
  const loot = ['known_loot', 'common_loot'].flatMap((field) => templateField(wikitext, field) ?? []).join('\n')
  if (loot) {
    const drops = parseMobLoot(loot, opts)
    if (drops.length) out.dropsWiki = drops
  }
  const quests = templateField(wikitext, 'related_quests')
  if (quests) {
    const uses = parseMobQuestLinks(quests)
    if (uses.length) out.quests = uses
  }
  // Read from the RAW field, not `unlink()`ed: `50% @ (a, b) at [[The Velium Keg]] No. 3 on map`
  // is one of the observed shapes, and stripping the link would leave `No. 3` adjacent to the
  // pair — harmless here (a lone number is not a pair) but the scan wants the text as written.
  const location = templateField(wikitext, 'location')
  if (location) {
    const spawns = parseMobLocations(location)
    if (spawns.length) out.locations = spawns
  }
  return out
}

// ---- LOCAL 1: the own-loot index -----------------------------------------------

/**
 * mob → what WE have looted off it, folded from the parsed `loot` event family (whose `source`
 * is the corpse's mob name). This is the source no wiki can be: personal, offline, always
 * current, and countable.
 *
 * Deliberately a plain in-memory index owned by the caller rather than a persisted cache: it is
 * CHARACTER-SCOPED and EPOCH-SCOPED (a pre-launch character's loot is a dead character's — see
 * AGENTS.md), and the loot history it is derived from is already replayed on every start. So it
 * is rebuilt by the same replay that rebuilds the loot module and can never drift from it.
 *
 * Stacked loots add their `count` (a `--You have looted 2 Bone Chips …--` is two items, not
 * one). A loot line with NO source ("from <mob>'s corpse" absent) is skipped rather than filed
 * under an empty mob — there is no mob to attribute it to.
 */
export class MobLootIndex {
  private byMob = new Map<string, Map<string, MobSeenDrop>>()

  reset(): void {
    this.byMob.clear()
  }

  /** Fold one loot event. `source` is the corpse's mob name (parser strips the `'s`). */
  note(item: string, source: string | undefined, ts: number, count = 1): void {
    if (!item || !source) return
    const key = mobKey(source)
    let items = this.byMob.get(key)
    if (!items) {
      items = new Map()
      this.byMob.set(key, items)
    }
    const ik = item.trim().toLowerCase()
    const row = items.get(ik)
    if (row) {
      row.count += count
      if (ts > row.lastTs) row.lastTs = ts
    } else {
      items.set(ik, { item: item.trim(), count, lastTs: ts })
    }
  }

  /** What we've looted off this mob — most-looted first, ties broken by recency. Never null. */
  drops(mob: string): MobSeenDrop[] {
    const items = this.byMob.get(mobKey(mob))
    if (!items) return []
    return [...items.values()].sort((a, b) => b.count - a.count || b.lastTs - a.lastTs)
  }

  /**
   * The union of what we've looted off EVERY spelling of ONE creature (JOS-142).
   *
   * The index files loot under the raw LOG name, and a raid god the log spells `Cazic-Thule` is
   * the same creature the roster and the wiki call `Cazic Thule`. `main/mobAliases.ts` is the one
   * place that statement lives; this method just reads the key list it produces. `mobKey` is
   * idempotent, so the caller may pass either display names or already-canonical keys.
   *
   * Counts ADD and `lastTs` takes the later — two spellings of one corpse's owner are one mob's
   * history, and reporting them separately would be the same lie as dropping one of them. The
   * display spelling kept is the first one the index recorded for that item, exactly as `note()`
   * already decides it within a single key.
   *
   * ONE spelling short-circuits to `drops()` unchanged — the byte-identical path for the 30
   * roster targets and every one of the 7.9k catalog mobs (JOS-137 constraint 4).
   */
  dropsAcross(spellings: readonly string[]): MobSeenDrop[] {
    if (spellings.length <= 1) return this.drops(spellings[0] ?? '')
    const merged = new Map<string, MobSeenDrop>()
    for (const spelling of spellings) {
      const items = this.byMob.get(mobKey(spelling))
      if (!items) continue
      for (const [ik, row] of items) {
        const prev = merged.get(ik)
        if (!prev) {
          merged.set(ik, { ...row })
          continue
        }
        prev.count += row.count
        if (row.lastTs > prev.lastTs) prev.lastTs = row.lastTs
      }
    }
    return [...merged.values()].sort((a, b) => b.count - a.count || b.lastTs - a.lastTs)
  }

  /** How many distinct mobs we have loot for (test/diagnostic handle). */
  get size(): number {
    return this.byMob.size
  }
}

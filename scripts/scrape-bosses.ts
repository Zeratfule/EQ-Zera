/**
 * Curated EQ Legends raid-target roster → src/renderer/src/data/eqlegends/bosses.json.
 * Each target's image is pulled from its wiki page via the MediaWiki pageimages API
 * (hotlinked at runtime; the renderer CSP allows https images).
 *
 *   npm run scrape:bosses                        (committed portraits are reused, not re-asked)
 *   npm run scrape:bosses -- --refresh-images    (re-ask the wikis for every portrait)
 *
 * The npm script runs node with `--use-system-ca` ON PURPOSE (measured 2026-10-08):
 * wiki.project1999.com serves an incomplete certificate chain, so Node's bundled CA store fails
 * every request with UNABLE_TO_VERIFY_LEAF_SIGNATURE while curl and browsers (which use the OS
 * verifier) succeed. That one TLS error is why the 2026-10-07 run lost every P99 portrait.
 *
 * `match` holds the exact in-log "slain" names used to detect kills.
 *
 * ERA (2026-12-09, Rulers of Kunark). Every target's era is READ, not typed: one batched
 * `prop=revisions` request pulls the wikitext of every eqlwiki page in the list, and the page's
 * `{{X Era}}` banner goes through `eraFromTag` (the planner's one token-to-expansion table). A
 * curated `era` is only the fallback for a page with no banner, and a curated era the wiki
 * contradicts stops the run. A target whose era is later than `CURRENT_ERA` also stops the run:
 * the roster is "what you can raid today", so Velious cannot ship in it before Velious does.
 */
import { withWikiKey } from './sources/wikiKey'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import type { BossData, RaidTarget } from '../src/shared/types'
import { CURRENT_ERA, eraFromTag, eraRank, type Era } from '../src/shared/planner/era'

const EQL = 'https://eqlwiki.com'
const P99 = 'https://wiki.project1999.com'
const UA = 'Mozilla/5.0 everquest-companion/0.2 (personal raid tracker)'
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Curated {
  name: string
  category: string
  /** eqlwiki page title override */
  page?: string
  /** Project 1999 wiki page title override (better classic NPC portraits) */
  p99?: string
  /** manual image URL override (highest priority) */
  image?: string
  match: string[]
  /** `match` names SEVERAL mobs fought together, not several spellings of one (types.ts) */
  encounter?: boolean
  zone?: string
  /** era fallback, used ONLY when the eqlwiki page carries no `{{X Era}}` banner */
  era?: Era
}

// Ordered as the EQL progression: classic (Nagafen -> Vox -> Yael -> Plane of Fear -> Plane of
// Hate -> Plane of Sky), then Rulers of Kunark (below). No Velious: see the file header.
const TARGETS: Curated[] = [
  // Open-world raid targets (early progression). Naggy/Vox are dragons, Yael a
  // lich — grouped as the pre-plane open-world bosses.
  { name: 'Lord Nagafen', category: 'Open World', match: ['Lord Nagafen'], zone: "Nagafen's Lair" },
  { name: 'Lady Vox', category: 'Open World', match: ['Lady Vox'], zone: 'Permafrost Keep' },
  { name: 'Master Yael', category: 'Open World', match: ['Master Yael'], zone: 'The Hole' },
  // Kedge Keep's dragon-fish (level 53), reported missing from the roster by a 0.12.0 user
  // (JOS-101). Log-form name verified TWICE against sources already in the repo/on disk:
  // mobs.json carries `{ page: 'Phinigel Autropos', name: 'Phinigel Autropos', level: '53',
  // zones: ['Kedge Keep'] }` (scraped from eqlwiki), and the owner's own log prints
  // `Your faction standing with Phinigel Autropos has been adjusted by ...` 17 times — the
  // faction is named for him, so the spelling is the game's, not the wiki's.
  { name: 'Phinigel Autropos', category: 'Open World', match: ['Phinigel Autropos'], zone: 'Kedge Keep' },

  // Plane of Fear
  { name: 'Cazic Thule', category: 'Plane of Fear', p99: 'Cazic Thule (God)', match: ['Cazic Thule', 'Cazic-Thule'], zone: 'Plane of Fear' },
  { name: 'Dread', category: 'Plane of Fear', match: ['Dread'], zone: 'Plane of Fear' },
  { name: 'Terror', category: 'Plane of Fear', match: ['Terror'], zone: 'Plane of Fear' },
  { name: 'Fright', category: 'Plane of Fear', match: ['Fright'], zone: 'Plane of Fear' },
  { name: 'A dracoliche', category: 'Plane of Fear', page: 'A dracoliche', match: ['a dracoliche', 'A dracoliche'], zone: 'Plane of Fear' },

  // Plane of Hate (Innoruuk + minis)
  // `Innoruuk` redirects to a lore disambiguation page (no banner) and `Magi P\`tasa` has no page
  // at all, so both carry the era fallback.
  { name: 'Innoruuk', category: 'Plane of Hate', page: 'Innoruuk', match: ['Innoruuk, the Prince of Hate', 'Innoruuk'], zone: 'Plane of Hate', era: 'classic' },
  { name: 'Maestro of Rancor', category: 'Plane of Hate', match: ['Maestro of Rancor'], zone: 'Plane of Hate' },
  { name: 'Lord of Loathing', category: 'Plane of Hate', match: ['Lord of Loathing'], zone: 'Plane of Hate' },
  { name: 'Lord of Ire', category: 'Plane of Hate', match: ['Lord of Ire'], zone: 'Plane of Hate' },
  { name: 'Master of Spite', category: 'Plane of Hate', match: ['Master of Spite'], zone: 'Plane of Hate' },
  { name: 'Mistress of Scorn', category: 'Plane of Hate', match: ['Mistress of Scorn'], zone: 'Plane of Hate' },
  { name: 'High Priest M`kari', category: 'Plane of Hate', match: ['High Priest M`kari'], zone: 'Plane of Hate' },
  { name: 'Magi P`tasa', category: 'Plane of Hate', match: ['Magi P`tasa'], zone: 'Plane of Hate', era: 'classic' },
  { name: 'Coercer T`vala', category: 'Plane of Hate', match: ['Coercer T`vala'], zone: 'Plane of Hate' },
  { name: 'Grandmaster R`Tal', category: 'Plane of Hate', match: ['Grandmaster R`Tal'], zone: 'Plane of Hate' },
  { name: 'Ashenbone Broodmaster', category: 'Plane of Hate', match: ['Ashenbone Broodmaster'], zone: 'Plane of Hate' },
  { name: 'Avatar of Abhorrence', category: 'Plane of Hate', match: ['Avatar of Abhorrence'], zone: 'Plane of Hate' },

  // Plane of Sky (island bosses, in island order)
  { name: 'Thunder Spirit Princess', category: 'Plane of Sky', match: ['Thunder Spirit Princess'], zone: 'Plane of Sky — Island 1' },
  { name: 'Noble Dojorn', category: 'Plane of Sky', match: ['Noble Dojorn'], zone: 'Plane of Sky — Island 1.5' },
  { name: 'Protector of Sky', category: 'Plane of Sky', match: ['Protector of Sky'], zone: 'Plane of Sky — Island 2' },
  { name: 'Gorgalosk', category: 'Plane of Sky', match: ['Gorgalosk'], zone: 'Plane of Sky — Island 3' },
  { name: 'Keeper of Souls', category: 'Plane of Sky', match: ['Keeper of Souls'], zone: 'Plane of Sky — Island 4' },
  { name: 'The Spiroc Lord', category: 'Plane of Sky', page: 'Spiroc Lord', match: ['The Spiroc Lord'], zone: 'Plane of Sky — Island 5' },
  { name: 'Bazzt Zzzt', category: 'Plane of Sky', match: ['Bazzt Zzzt'], zone: 'Plane of Sky — Island 6' },
  { name: 'Sister of the Spire', category: 'Plane of Sky', match: ['Sister of the Spire'], zone: 'Plane of Sky — Island 7', era: 'classic' }, // page has no era banner
  { name: 'Eye of Veeshan', category: 'Plane of Sky', match: ['Eye of Veeshan'], zone: 'Plane of Sky — Island 8' },

  // Plane of Sky — the Efreeti Cycle (a spawn chain that FOLLOWS Eye in the
  // wiki's boss listing). Noble Dojorn (Island 1.5, above) is the "first kill in
  // the Efreeti Cycle"; killing him spawns the Overseer of Air (the wiki's
  // "second boss in the Efreeti Cycle", up on Island 4), whose death spawns the
  // Hand of Veeshan back on Island 8 (the final Efreeti-Cycle kill, sharing the
  // island with the Eye). These were missing from the roster — the log shows
  // both killed ('Overseer of Air has been slain by …', 'The Hand of Veeshan has
  // been slain by …'). The Hand's log name carries a leading 'the'/'The'
  // (lowercase mid-sentence, capitalized on the slain-by line) — bossStatus's
  // matchKey strips a single leading article, so 'hand of veeshan' matches both.
  // Overseer of Air's eqlwiki page carries no era banner, hence the fallback.
  { name: 'Overseer of Air', category: 'Plane of Sky', match: ['Overseer of Air'], zone: 'Plane of Sky — Efreeti Cycle (Island 4)', era: 'classic' },
  { name: 'The Hand of Veeshan', category: 'Plane of Sky', page: 'The Hand of Veeshan', match: ['The Hand of Veeshan', 'the Hand of Veeshan'], zone: 'Plane of Sky — Efreeti Cycle (Island 8)' },

  // ---- RULERS OF KUNARK (live 2026-12-08) ----
  // The instanced raids are EQ LEGENDS' OWN boss lists, read off each zone's eqlwiki raid page
  // (Karnor's Castle, Chardok, Old Sebilis, Veeshan's Peak) on 2027-01-01 after a Discord report.
  // The launch-day list came from the wiki's pre-launch import of classic EQ, which had Venril
  // Sathir in Karnor's and three Veeshan's Peak dragons EQ Legends has already killed off.
  // Slain-line spellings are the wiki's and mostly not yet seen in a log.
  //
  // The four classic open-world dragons, in level order. EQ Legends moved each into a raid instance:
  // Faydedar to Lake of Ill Omen, the three 60s to Skyfire Mountains.
  { name: 'Faydedar', category: 'Kunark Dragons', match: ['Faydedar'], zone: 'Lake of Ill Omen' },
  { name: 'Gorenaire', category: 'Kunark Dragons', match: ['Gorenaire'], zone: 'Skyfire Mountains' },
  { name: 'Severilous', category: 'Kunark Dragons', match: ['Severilous'], zone: 'Skyfire Mountains' },
  { name: 'Talendor', category: 'Kunark Dragons', match: ['Talendor'], zone: 'Skyfire Mountains' },

  // Karnor's Castle, in raid-map order. The Protectors are ONE fight of three mobs (one chest).
  { name: 'Watch Captain Troveg', category: "Karnor's Castle", match: ['Watch Captain Troveg'], zone: "Karnor's Castle" },
  { name: 'Enraged Pawbuster', category: "Karnor's Castle", match: ['Enraged Pawbuster'], zone: "Karnor's Castle" },
  { name: 'Plague Caller of Sathir', category: "Karnor's Castle", match: ['Plague Caller of Sathir'], zone: "Karnor's Castle" },
  {
    name: 'The Protectors',
    category: "Karnor's Castle",
    page: 'Mortiferous Protector',
    match: ['Mortiferous Protector', 'Praesidium Protector', 'Atrox Protector'],
    encounter: true,
    zone: "Karnor's Castle",
    era: 'kunark'
  },
  { name: 'Drusella Sathir', category: "Karnor's Castle", match: ['Drusella Sathir'], zone: "Karnor's Castle" },

  // Chardok, in raid-map order.
  { name: 'Prince Selrach Di`Zok', category: 'Chardok', page: "Prince Selrach Di'zok", match: ['Prince Selrach Di`Zok'], zone: 'Chardok' },
  { name: 'Loremaster Piza`tak', category: 'Chardok', match: ['Loremaster Piza`tak'], zone: 'Chardok' },
  { name: 'Grand Lorekeeper Kino Shai`din', category: 'Chardok', match: ['Grand Lorekeeper Kino Shai`din'], zone: 'Chardok' },
  { name: 'Overking Bathezid', category: 'Chardok', match: ['Overking Bathezid'], zone: 'Chardok' },
  { name: 'Grand Advisor Zum`uul', category: 'Chardok', match: ['Grand Advisor Zum`uul'], zone: 'Chardok' },
  { name: 'Queen Velazul Di`Zok', category: 'Chardok', match: ['Queen Velazul Di`Zok'], zone: 'Chardok' },

  // Sebilis
  { name: 'Tolapumj', category: 'Sebilis', match: ['Tolapumj'], zone: 'Old Sebilis' },
  { name: 'Sebilite Protector', category: 'Sebilis', match: ['Sebilite Protector'], zone: 'Old Sebilis' },
  { name: 'Trakanon', category: 'Sebilis', match: ['Trakanon'], zone: 'Old Sebilis' },

  // Veeshan's Peak: Venril Sathir's invaders, then the three dragons still standing.
  { name: 'Commander Grimsnarl', category: "Veeshan's Peak", match: ['Commander Grimsnarl'], zone: "Veeshan's Peak" },
  { name: 'Venril`s Left Hand', category: "Veeshan's Peak", match: ['Venril`s Left Hand'], zone: "Veeshan's Peak" },
  { name: 'Venril Sathir', category: "Veeshan's Peak", match: ['Venril Sathir'], zone: "Veeshan's Peak" },
  { name: 'Drolvarg Scoundrel', category: "Veeshan's Peak", match: ['Drolvarg Scoundrel'], zone: "Veeshan's Peak" },
  { name: 'Hoshkar', category: "Veeshan's Peak", match: ['Hoshkar'], zone: "Veeshan's Peak" },
  { name: 'Nexona', category: "Veeshan's Peak", match: ['Nexona'], zone: "Veeshan's Peak" },
  { name: 'Phara Dar', category: "Veeshan's Peak", match: ['Phara Dar'], zone: "Veeshan's Peak" }
]

/** Scraper etiquette (AGENTS.md LAW): one request at a time, at least a second apart. */
const DELAY_MS = 1000
const MAX_ATTEMPTS = 5
/** MediaWiki's per-request title limit for an anonymous client (AGENTS.md: measured at 50). */
const BATCH = 50

/**
 * One page's parsed HTML, or `undefined` when the wiki ANSWERED that the page does not exist.
 *
 * A FAILED REQUEST IS NOT A MISSING PAGE. Until 2026-10-08 every error (timeout, 429, 5xx, a
 * non-JSON body) was swallowed into `undefined`, and `undefined` from the P99 wiki means "fall
 * back to eqlwiki". The 2026-10-07 rescrape hit exactly that: every P99 request failed, so all 29
 * portraits silently switched host, and Protector of Sky picked up eqlwiki's empty `Item_.png`
 * placeholder. Now a transport failure retries with backoff (obeying Retry-After) and then STOPS
 * the run, so a bad night on one wiki can never rewrite the roster.
 */
async function pageHtml(apiBase: string, page: string): Promise<string | undefined> {
  const url = `${apiBase}/api.php?action=parse&page=${encodeURIComponent(
    page
  )}&prop=text&format=json&redirects=1&maxlag=5`
  return answered(url, `${apiBase} "${page}"`, readParse)
}

/** One request until the wiki ANSWERS it: paced, retried with backoff, and fatal when it never does. */
async function answered<T>(url: string, what: string, read: (json: unknown, waitMs: number) => Attempt<T>): Promise<T> {
  let lastError = ''
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await sleep(attempt === 0 ? DELAY_MS : DELAY_MS * 2 ** attempt)
    const result = await attemptOnce(url, read)
    if (result.ok) return result.value
    // A bot challenge is a policy answer, not a bad night: retrying it is just knocking harder.
    if (result.challenged) throw new ChallengeError(`${what} was answered with a bot challenge`)
    lastError = result.error
    if (result.waitMs > 0) await sleep(result.waitMs)
  }
  throw new Error(`${what}: no answer after ${String(MAX_ATTEMPTS)} attempts (${lastError})`)
}

/** The host put its API behind a bot challenge (Cloudflare `cf-mitigated: challenge`). */
class ChallengeError extends Error {}

type Attempt<T> = { ok: true; value: T } | { ok: false; error: string; waitMs: number; challenged?: boolean }

/** One request. `ok` means the wiki ANSWERED (a page, or "no such page"); anything else retries. */
async function attemptOnce<T>(url: string, read: (json: unknown, waitMs: number) => Attempt<T>): Promise<Attempt<T>> {
  try {
    const res = await fetch(url, withWikiKey(url, { headers: { 'User-Agent': UA } }))
    // MEASURED 2026-12-09: wiki.project1999.com now answers every API request with HTTP 403 and
    // `cf-mitigated: challenge` (a "Just a moment..." page), whatever the pacing.
    if (res.headers.get('cf-mitigated') === 'challenge') {
      return { ok: false, error: 'bot challenge', waitMs: 0, challenged: true }
    }
    const retryAfter = Number(res.headers.get('retry-after'))
    const waitMs = retryAfter > 0 ? retryAfter * 1000 : 0
    if (res.status === 429 || res.status >= 500) return { ok: false, error: `HTTP ${String(res.status)}`, waitMs }
    return read(await res.json(), waitMs)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), waitMs: 0 }
  }
}

interface ParseBody {
  parse?: { text?: string | { '*'?: string } }
  error?: { code?: string }
}

function readParse(body: unknown, waitMs: number): Attempt<string | undefined> {
  const json = body as ParseBody
  // The maxlag deferral arrives as HTTP 200 with an error body + Retry-After (AGENTS.md).
  if (json.error?.code === 'maxlag') return { ok: false, error: 'maxlag', waitMs: waitMs || 5000 }
  if (json.error) return { ok: true, value: undefined } // the wiki answered: no such page
  const t = json.parse?.text
  return { ok: true, value: typeof t === 'string' ? t : t?.['*'] }
}

interface RevisionsPage {
  title: string
  missing?: boolean
  revisions?: { slots?: { main?: { content?: string } } }[]
}

interface RevisionsBody {
  error?: { code?: string; info?: string }
  query?: {
    normalized?: { from: string; to: string }[]
    redirects?: { from: string; to: string }[]
    pages?: RevisionsPage[]
  }
}

/** The wikitext of every page that exists, by its own title. */
function pageTexts(pages: RevisionsPage[]): Map<string, string> {
  const byTitle = new Map<string, string>()
  for (const p of pages) {
    const text = p.revisions?.[0]?.slots?.main?.content
    if (!p.missing && text !== undefined) byTitle.set(p.title, text)
  }
  return byTitle
}

/** Re-key `byTitle` so each ASKED title also finds its text through normalization and redirects. */
function followHops(byTitle: Map<string, string>, hops: { from: string; to: string }[]): Map<string, string> {
  const hop = new Map(hops.map((r) => [r.from, r.to] as const))
  const out = new Map(byTitle)
  for (const title of hop.keys()) {
    let at = title
    for (let i = 0; i < 3 && hop.has(at); i++) at = hop.get(at) ?? at
    const text = byTitle.get(at)
    if (text !== undefined) out.set(title, text)
  }
  return out
}

/** A batch of page wikitexts keyed by the title ASKED FOR (normalization and redirects followed). */
function readRevisions(body: unknown, waitMs: number): Attempt<Map<string, string>> {
  const json = body as RevisionsBody
  if (json.error?.code === 'maxlag') return { ok: false, error: 'maxlag', waitMs: waitMs || 5000 }
  // Unlike `parse`, a revisions query reports a missing page inside `pages`; an error is a refusal.
  if (json.error || !json.query) return { ok: false, error: json.error?.info ?? 'no query', waitMs: 0 }
  const q = json.query
  return { ok: true, value: followHops(pageTexts(q.pages ?? []), [...(q.normalized ?? []), ...(q.redirects ?? [])]) }
}

/** Every listed eqlwiki page's wikitext, `BATCH` titles per request (AGENTS.md: pull in bulk). */
async function eqlWikitexts(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (let i = 0; i < titles.length; i += BATCH) {
    const chunk = titles.slice(i, i + BATCH).join('|')
    const url = `${EQL}/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&formatversion=2&redirects=1&maxlag=5&titles=${encodeURIComponent(chunk)}`
    const got = await answered(url, `${EQL} wikitext batch ${String(i / BATCH + 1)}`, readRevisions)
    for (const [k, v] of got) out.set(k, v)
  }
  return out
}

/**
 * The era a mob page's head banner names: `{{Kunark Era}}` is kunark, `{{Fear Era}}` classic.
 * HEAD-ANCHORED like the item reader (`parseEraTag`): only what precedes the `{{Namedmobpage`
 * template counts, so an era template quoted further down is never read as the page's own.
 */
function pageEra(wikitext: string): Era | null {
  const at = wikitext.search(/\{\{\s*Namedmobpage\b/i)
  const head = at < 0 ? wikitext.slice(0, 400) : wikitext.slice(0, at)
  const m = /\{\{\s*([A-Za-z][A-Za-z0-9 _'`-]*?)[ _]+Era\s*\}\}/.exec(head)
  return m ? eraFromTag(m[1].replace(/[_\s]+/g, ' ')) : null
}

/** A target's era from its wiki page (the curated value only as the fallback), gated on today's. */
function resolveEra(t: Curated, wikitext: string | undefined): Era {
  const wiki = wikitext === undefined ? null : pageEra(wikitext)
  if (wiki && t.era && wiki !== t.era) {
    throw new Error(`${t.name}: the wiki says ${wiki} but the curated fallback says ${t.era}; fix the list`)
  }
  const era = wiki ?? t.era
  if (!era) throw new Error(`${t.name}: its eqlwiki page names no era and the list gives no fallback`)
  if (eraRank(era) > eraRank(CURRENT_ERA)) {
    throw new Error(`${t.name} is ${era} content and EQ Legends ships ${CURRENT_ERA}; it cannot be in the roster yet`)
  }
  return era
}

function imgSrcs(html: string): string[] {
  return [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]).filter((s) => s.includes('/images/'))
}

/** Project 1999 wiki: prefer the "Npc_*" portrait convention. */
async function p99Image(page: string): Promise<string | undefined> {
  const html = await pageHtml(P99, page)
  if (!html) return undefined
  const srcs = imgSrcs(html)
  const pick = srcs.find((s) => /Npc_/i.test(s)) ?? srcs.find((s) => !/Item_|WarningIcon|\.svg/i.test(s))
  if (!pick) return undefined
  return pick.startsWith('http') ? pick : P99 + pick
}

/** EQ Legends wiki fallback: first image that is not a loot icon or page furniture. */
async function eqlImage(page: string): Promise<string | undefined> {
  const html = await pageHtml(EQL, page)
  if (!html) return undefined
  // `Item_\d*` — a loot icon, or the bare `Item_.png` placeholder an item box with no icon id draws.
  // `WarningIcon` / `Map_Icon` are template furniture (the Kunark dragon pages carry both and no
  // portrait at all, measured 2026-12-09), never a picture of the mob.
  const pick = imgSrcs(html).find((s) => !/Item_\d*\.|WarningIcon|Map_Icon|\.svg/i.test(s))
  if (!pick) return undefined
  return pick.startsWith('http') ? pick : EQL + pick
}

/** Set once P99 answers with a bot challenge; no further P99 request is sent this run. */
let p99Challenged = false

/**
 * Multi-source image resolution: manual override → P99 portrait → eqlwiki.
 *
 * A P99 BOT CHALLENGE DOES NOT FALL THROUGH TO EQLWIKI, for the same reason a P99 outage stops
 * the run (see `pageHtml`): "P99 would not say" is not "P99 has no portrait", and treating it as
 * one is the silent host switch of 2026-10-07. The target ships without a portrait instead (the
 * card draws its initials) and the run says so; committed portraits are never re-asked anyway.
 */
async function fetchImage(t: Curated): Promise<string | undefined> {
  if (t.image) return t.image
  if (p99Challenged) return undefined
  try {
    const p99 = await p99Image(t.p99 ?? t.name)
    if (p99) return p99
  } catch (err) {
    if (!(err instanceof ChallengeError)) throw err
    p99Challenged = true
    console.warn(`  ! ${err.message}; targets without a committed portrait will ship without one`)
    return undefined
  }
  return eqlImage(t.page ?? t.name)
}

const here = dirname(fileURLToPath(import.meta.url))
const outPath = resolve(here, '../src/renderer/src/data/eqlegends/bosses.json')

/**
 * The portraits already in the committed roster, by target name. A portrait is fetched ONCE: it is
 * bundled into the installer (`npm run fetch:images`) under its URL, so re-asking a wiki for it on
 * every scrape is a request that can only make things worse. `--refresh-images` re-asks anyway.
 */
function committedImages(): Map<string, string> {
  if (process.argv.includes('--refresh-images') || !existsSync(outPath)) return new Map()
  const prev = JSON.parse(readFileSync(outPath, 'utf8')) as BossData
  return new Map(prev.targets.flatMap((t) => (t.image ? [[t.name, t.image] as const] : [])))
}

/** Every target's era, or one error naming every target whose era is missing or not yet live. */
async function resolveAllEras(): Promise<Era[]> {
  const texts = await eqlWikitexts([...new Set(TARGETS.map((t) => t.page ?? t.name))])
  const problems: string[] = []
  const eras = TARGETS.map((t) => {
    try {
      return resolveEra(t, texts.get(t.page ?? t.name))
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err))
      return CURRENT_ERA
    }
  })
  if (problems.length > 0) throw new Error(`era check failed:\n  ${problems.join('\n  ')}`)
  return eras
}

async function main(): Promise<void> {
  // Eras first: one batched request, and a bad era fails the run before any image is fetched.
  const eras = await resolveAllEras()
  const kept = committedImages()
  const targets: RaidTarget[] = []
  let withImg = 0
  for (const [i, t] of TARGETS.entries()) {
    const image = t.image ?? kept.get(t.name) ?? (await fetchImage(t))
    if (image) withImg++
    targets.push({ name: t.name, category: t.category, match: t.match, encounter: t.encounter, zone: t.zone, era: eras[i], image })
    console.log(`  ${image ? '🖼 ' : '·  '}${t.name} (${eras[i]})`)
  }
  const data: BossData = { scrapedAt: new Date().toISOString(), targets }
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, JSON.stringify(data, null, 2))
  console.log(`\nWrote ${targets.length} targets (${withImg} with images) → ${outPath}`)
}

void main()

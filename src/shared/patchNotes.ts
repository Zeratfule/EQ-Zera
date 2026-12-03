// patchNotes.ts — the EverQuest Legends news and patch notes: the cache, what is unread, and what
// to fetch. Two SECTIONS of the same site share it: patch notes (`/patch-notes`, patches and
// hotfixes) and EQL News (`/news`, announcements, producer's letters, events). Every row carries
// its kind, and the kind says which section (and so which URL) it belongs to.
//
// Main fetches (src/main/patchNotes.ts); this file is every DECISION about what it fetched, pure so
// node tests can drive it with a clock of their own:
//
//   * WHICH ARTICLES: the newest one of each section every check (the devs do edit a fresh post),
//     then any not yet downloaded, newest first, at most `MAX_ARTICLES_PER_CHECK`. A posted note
//     otherwise never changes, so a downloaded one is never asked for again.
//   * WHAT IS NEW: a post in this index that the previous index of its section did not have. The
//     FIRST index a section ever reads is a baseline, not news: nothing is announced, and every post
//     but its newest starts read. So a fresh install shows one unread patch note and one unread news
//     post, and an install that cached patch notes before news existed gains exactly one unread
//     news post (the migration: the cache shape is unchanged, a missing section is a first run).
//   * WHEN TO ASK ON LAUNCH: every launch, unless the last attempts failed, in which case the wait
//     doubles from 10 minutes up to 12 hours. The manual "Check now" ignores the wait.
//
// The view the renderer draws is built here too (`buildView`), already sorted, already counted,
// so the renderer never filters or sorts it.

import { normalizeNodes } from './patchNotesHtml'
import {
  PAGE_NAME_RE,
  sectionOf,
  sortNewestFirst,
  type PatchNoteArticle,
  type PatchNoteKind,
  type PatchNoteSection,
  type PatchNoteSummary
} from './patchNotesParse'

/** The one host the patch notes and the news come from. */
export const PATCH_NOTES_ORIGIN = 'https://www.everquestlegends.com'
export const PATCH_NOTES_PATH = '/patch-notes'
export const NEWS_PATH = '/news'

/** The sections a check reads, in order. */
export const SECTIONS: readonly PatchNoteSection[] = ['notes', 'news']

export const MAX_ARTICLES_PER_CHECK = 8
const BACKOFF_BASE_MS = 10 * 60_000
const BACKOFF_MAX_MS = 12 * 60 * 60_000

function sectionPath(section: PatchNoteSection): string {
  return section === 'news' ? NEWS_PATH : PATCH_NOTES_PATH
}

export function indexUrl(origin: string, section: PatchNoteSection = 'notes'): string {
  return `${origin}${sectionPath(section)}`
}

/** The page for one post. `pageName` must already have passed `PAGE_NAME_RE`. */
export function articleUrl(origin: string, pageName: string, kind: PatchNoteKind = 'patch'): string {
  return `${origin}${sectionPath(sectionOf(kind))}/${pageName}`
}

/** The disk cache, whole. */
export interface PatchNotesCache {
  v: 1
  /** Newest first. Empty until the first successful check. */
  index: PatchNoteSummary[]
  articles: Record<string, PatchNoteArticle>
  /** Page names the user has opened (or that were read by the first-run baseline). */
  read: string[]
  lastOkAt: number | null
  failures: number
  lastFailureAt: number | null
  /**
   * Posts whose page answered but could not be read, by page name, with when. Each is skipped for
   * `UNREADABLE_RETRY_MS` so one broken post cannot block the rest of the backlog. Optional on disk
   * (a cache written before it existed reads as none).
   */
  unreadable: Record<string, number>
}

export const EMPTY_PATCH_NOTES_CACHE: PatchNotesCache = {
  v: 1,
  index: [],
  articles: {},
  read: [],
  lastOkAt: null,
  failures: 0,
  lastFailureAt: null,
  unreadable: {}
}

/** How long a post that could not be read is left alone before it is asked for again. */
export const UNREADABLE_RETRY_MS = 3 * 24 * 60 * 60_000

/** Own-key lookups only: a page name like `constructor` must never find Object.prototype. */
function has(record: Record<string, unknown>, key: string): boolean {
  // `Object.hasOwn`'s meaning; spelled out because the renderer's lib predates ES2022.
  return Object.prototype.hasOwnProperty.call(record, key)
}

function keepNamed(record: Record<string, number>, names: ReadonlySet<string>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [name, at] of Object.entries(record)) if (names.has(name) && Number.isFinite(at)) out[name] = at
  return out
}

function finiteOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function normalizeSummary(raw: unknown): PatchNoteSummary | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  if (typeof r.pageName !== 'string' || !PAGE_NAME_RE.test(r.pageName)) return null
  if (typeof r.title !== 'string' || typeof r.postedAt !== 'number' || !Number.isFinite(r.postedAt)) return null
  const kind: PatchNoteKind = r.kind === 'hotfix' || r.kind === 'news' ? r.kind : 'patch'
  return { pageName: r.pageName, title: r.title.slice(0, 200), postedAt: r.postedAt, kind }
}

function normalizeArticle(pageName: string, raw: unknown): PatchNoteArticle | null {
  if (!PAGE_NAME_RE.test(pageName) || typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  return {
    pageName,
    title: typeof r.title === 'string' ? r.title.slice(0, 200) : '',
    posted: typeof r.posted === 'string' ? r.posted.slice(0, 40) : null,
    body: normalizeNodes(r.body),
    pictures: r.pictures === true,
    fetchedAt: finiteOrNull(r.fetchedAt) ?? 0
  }
}

function normalizeArticles(raw: unknown, keep: ReadonlySet<string>): Record<string, PatchNoteArticle> {
  const out: Record<string, PatchNoteArticle> = {}
  if (typeof raw !== 'object' || raw === null) return out
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!keep.has(name)) continue
    const a = normalizeArticle(name, value)
    if (a) out[name] = a
  }
  return out
}

/** A cache read back from disk, every field re-checked. Anything unreadable is the empty cache. */
export function normalizeCache(raw: unknown): PatchNotesCache {
  if (typeof raw !== 'object' || raw === null) return EMPTY_PATCH_NOTES_CACHE
  const r = raw as Record<string, unknown>
  const rows = Array.isArray(r.index) ? r.index.map(normalizeSummary) : []
  const index = sortNewestFirst(rows.filter((x): x is PatchNoteSummary => x !== null))
  const names = new Set(index.map((x) => x.pageName))
  const read = Array.isArray(r.read) ? r.read.filter((x): x is string => typeof x === 'string' && names.has(x)) : []
  return {
    v: 1,
    index,
    articles: normalizeArticles(r.articles, names),
    read: [...new Set(read)],
    lastOkAt: finiteOrNull(r.lastOkAt),
    failures: typeof r.failures === 'number' && r.failures > 0 ? Math.min(Math.floor(r.failures), 32) : 0,
    lastFailureAt: finiteOrNull(r.lastFailureAt),
    unreadable:
      typeof r.unreadable === 'object' && r.unreadable !== null && !Array.isArray(r.unreadable)
        ? keepNamed(r.unreadable as Record<string, number>, names)
        : {}
  }
}

/** The result of taking in a freshly fetched index. */
export interface IndexApplied {
  cache: PatchNotesCache
  /** Notes this index has that the previous one did not, newest first. Empty on a first run. */
  arrived: PatchNoteSummary[]
}

/**
 * Take in a fresh index of ONE section; the other section's rows are left exactly as they were.
 * Articles and read marks for posts no longer listed are let go, so the cache never outgrows the
 * two indexes. On a section's FIRST index (no row of it cached) every post of it but the newest is
 * marked read and nothing counts as arrived.
 *
 * NAME COLLISIONS: the page name is the cache key, so the two sections cannot share one. The
 * section that listed a name FIRST keeps it (a check reads patch notes before news, so on a fresh
 * install that is the patch note); the same name in the other section's index is skipped, and
 * stays skipped while the first one is listed.
 */
export function applyIndex(
  cache: PatchNotesCache,
  fresh: readonly PatchNoteSummary[],
  now: number,
  section: PatchNoteSection = 'notes'
): IndexApplied {
  const others = cache.index.filter((x) => sectionOf(x.kind) !== section)
  const taken = new Set(others.map((x) => x.pageName))
  const mine = sortNewestFirst(fresh.filter((x) => sectionOf(x.kind) === section && !taken.has(x.pageName)))
  const index = sortNewestFirst([...others, ...mine])
  const names = new Set(index.map((x) => x.pageName))
  const previous = cache.index.filter((x) => sectionOf(x.kind) === section)
  const firstRun = previous.length === 0
  const before = new Set(previous.map((x) => x.pageName))
  const arrived = firstRun ? [] : mine.filter((x) => !before.has(x.pageName))
  const kept = cache.read.filter((n) => names.has(n))
  const read = firstRun ? [...new Set([...kept, ...mine.slice(1).map((x) => x.pageName)])] : kept
  const articles: Record<string, PatchNoteArticle> = {}
  for (const [name, a] of Object.entries(cache.articles)) if (names.has(name)) articles[name] = a
  const unreadable = keepNamed(cache.unreadable, names)
  return {
    cache: { ...cache, index, articles, read, lastOkAt: now, failures: 0, lastFailureAt: null, unreadable },
    arrived
  }
}

/** Was this post found unreadable recently enough to leave it alone at `now`? */
function restingUnreadable(cache: PatchNotesCache, pageName: string, now: number): boolean {
  return has(cache.unreadable, pageName) && now - cache.unreadable[pageName] < UNREADABLE_RETRY_MS
}

/**
 * Which articles to download this check: the newest of each section always, then missing ones,
 * newest first. Each entry carries its kind, because the kind picks the URL. A post that could not
 * be read in the last `UNREADABLE_RETRY_MS` is left out, head or not.
 */
export function planArticleFetches(cache: PatchNotesCache, now: number, max = MAX_ARTICLES_PER_CHECK): PatchNoteSummary[] {
  const newest = new Set<string>()
  for (const section of SECTIONS) {
    const first = cache.index.find((x) => sectionOf(x.kind) === section)
    if (first) newest.add(first.pageName)
  }
  const wanted = cache.index.filter((x) => !restingUnreadable(cache, x.pageName, now))
  // The section heads first (newest first), so a long backlog can never crowd one out.
  const heads = wanted.filter((x) => newest.has(x.pageName))
  const missing = wanted.filter((x) => !newest.has(x.pageName) && !has(cache.articles, x.pageName))
  return [...heads, ...missing].slice(0, Math.max(max, heads.length))
}

/** Store one downloaded article. A note no longer in the index is not kept. */
export function applyArticle(cache: PatchNotesCache, article: PatchNoteArticle): PatchNotesCache {
  if (!cache.index.some((x) => x.pageName === article.pageName)) return cache
  const unreadable: Record<string, number> = {}
  for (const [name, at] of Object.entries(cache.unreadable)) if (name !== article.pageName) unreadable[name] = at
  return { ...cache, articles: { ...cache.articles, [article.pageName]: article }, unreadable }
}

/** Record that a listed post's page answered but could not be read. */
export function noteUnreadable(cache: PatchNotesCache, pageName: string, now: number): PatchNotesCache {
  if (!cache.index.some((x) => x.pageName === pageName)) return cache
  return { ...cache, unreadable: { ...cache.unreadable, [pageName]: now } }
}

/** Mark one note read, or every note when `pageName` is null. */
export function markRead(cache: PatchNotesCache, pageName: string | null): PatchNotesCache {
  if (pageName === null) return { ...cache, read: cache.index.map((x) => x.pageName) }
  if (cache.read.includes(pageName) || !cache.index.some((x) => x.pageName === pageName)) return cache
  return { ...cache, read: [...cache.read, pageName] }
}

export function unreadCount(cache: PatchNotesCache): number {
  const read = new Set(cache.read)
  return cache.index.reduce((n, x) => (read.has(x.pageName) ? n : n + 1), 0)
}

/** Record a failed check. */
export function noteFailure(cache: PatchNotesCache, now: number): PatchNotesCache {
  return { ...cache, failures: Math.min(cache.failures + 1, 32), lastFailureAt: now }
}

/** How long after `lastFailureAt` the next automatic check waits. 0 when nothing has failed. */
export function backoffMs(failures: number): number {
  if (failures <= 0) return 0
  return Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_MAX_MS)
}

/** May a launch check run now? A manual check never asks. */
export function shouldAutoCheck(cache: PatchNotesCache, now: number): boolean {
  if (cache.failures === 0 || cache.lastFailureAt === null) return true
  return now - cache.lastFailureAt >= backoffMs(cache.failures)
}

// ---- the view ---------------------------------------------------------------------------------

/** One row of the list, as drawn. */
export interface PatchNoteRow extends PatchNoteSummary {
  url: string
  read: boolean
  /** Is the body on disk? A row without one still links out. */
  downloaded: boolean
  /** Its page answered but could not be read (it is retried after a few days). */
  unreadable: boolean
}

/** The note a launch announces, once. */
export interface PatchNoteNotice {
  pageName: string
  title: string
  /** How many arrived together; the notice names the newest. */
  count: number
}

/** Everything the Patch Notes tab, the nav badge and the notice draw. */
export interface PatchNotesView {
  /** The launch check preference. */
  enabled: boolean
  /** False when this build has no origin to ask (the headless test build without a stub). */
  available: boolean
  checking: boolean
  lastOkAt: number | null
  /** A sentence for the last check that failed, or null. */
  error: string | null
  unread: number
  /** Every row, both sections, newest first. */
  rows: PatchNoteRow[]
  /** The rows each list filter shows, already cut, with their unread count. */
  lists: Record<NewsFilter, NewsList>
  notice: PatchNoteNotice | null
}

/** The tab's list filter: every post, only EQL News, or only patch notes (patches and hotfixes). */
export type NewsFilter = 'all' | PatchNoteSection

export interface NewsList {
  rows: PatchNoteRow[]
  unread: number
}

function listOf(rows: PatchNoteRow[]): NewsList {
  return { rows, unread: rows.reduce((n, r) => (r.read ? n : n + 1), 0) }
}

export interface ViewState {
  enabled: boolean
  available: boolean
  checking: boolean
  error: string | null
  notice: PatchNoteNotice | null
}

export function buildView(cache: PatchNotesCache, state: ViewState): PatchNotesView {
  const read = new Set(cache.read)
  const rows = cache.index.map((x) => ({
    ...x,
    url: articleUrl(PATCH_NOTES_ORIGIN, x.pageName, x.kind),
    read: read.has(x.pageName),
    downloaded: has(cache.articles, x.pageName),
    unreadable: has(cache.unreadable, x.pageName)
  }))
  return {
    ...state,
    lastOkAt: cache.lastOkAt,
    unread: unreadCount(cache),
    rows,
    lists: {
      all: listOf(rows),
      news: listOf(rows.filter((r) => sectionOf(r.kind) === 'news')),
      notes: listOf(rows.filter((r) => sectionOf(r.kind) === 'notes'))
    }
  }
}

/** The notice for a batch of arrivals, or null when nothing arrived. */
export function noticeFor(arrived: readonly PatchNoteSummary[]): PatchNoteNotice | null {
  const newest = arrived[0]
  return newest === undefined ? null : { pageName: newest.pageName, title: newest.title, count: arrived.length }
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const TITLE_DATE_RE = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s*$/

/**
 * THE DAY A NOTE IS FOR, as a timestamp to format (2026-11-15). The index's `start_date_epoch`
 * is a moment near midnight UTC, so formatting it in a US time zone printed the day BEFORE
 * ("Hotfix Patch Notes - September 29, 2026" showed Sep 28). Every title states the developers'
 * own date, so that wins; noon UTC keeps it on the same calendar day in every time zone. A title
 * without a date falls back to the epoch, also pinned to its UTC day.
 */
export function noteDay(title: string, postedAt: number): number {
  const m = TITLE_DATE_RE.exec(title.trim())
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1
  if (m && month >= 0) return Date.UTC(Number(m[3]), month, Number(m[2]), 12)
  const d = new Date(postedAt)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12)
}

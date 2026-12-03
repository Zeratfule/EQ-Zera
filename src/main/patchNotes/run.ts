// patchNotes/run.ts — one check for EverQuest Legends patch notes and EQL News, with every effect
// injected.
//
// Electron-free so tests/patchNotesRun.test.mts drives it with a fake network and a fake clock.
// The rules it carries out are in src/shared/patchNotes.ts; what this file adds is the ORDER:
//
//   1. the indexes, one per section (patch notes, then news), one at a time.
//      * the FIRST index failing to arrive stops the check and starts the backoff: the site is
//        down or this PC is offline, so nothing else would arrive either.
//      * a LATER index failing to arrive, once a section was read, skips that section only (its
//        cached rows stay as they were) and the check goes on: the site is up, the other section's
//        posts still download, and the tab says it answered only in part. No backoff.
//      * a page that answered but is not an index this app can read skips that section only too.
//        Only when NO section could be read does the check count toward the backoff.
//   2. the planned articles, ONE AT A TIME, never in parallel. A request that fails stops the rest
//      for this check (and counts toward the backoff); what already landed is kept. A page that
//      answered but could not be read is recorded and SKIPPED (left alone for a few days by the
//      planner), so one broken post can never block the backlog behind it.
//   3. the cache is saved and the view pushed after every index and after every article, so the
//      tab fills in as the downloads land and a quit mid-check loses nothing already fetched.

import {
  SECTIONS,
  applyArticle,
  applyIndex,
  articleUrl,
  indexUrl,
  noteFailure,
  noteUnreadable,
  planArticleFetches,
  type PatchNotesCache
} from '../../shared/patchNotes'
import { parseArticle, parseIndex, type PatchNoteSummary } from '../../shared/patchNotesParse'
import type { KeepHref } from '../../shared/patchNotesHtml'

export interface CheckDeps {
  origin: string
  /** GET a page's text. Rejects on a network error, a timeout or a non-2xx answer. */
  fetchText: (url: string) => Promise<string>
  now: () => number
  keepHref: KeepHref
  /** Persist and publish an intermediate cache. Never throws. */
  progress: (cache: PatchNotesCache) => Promise<void>
}

export interface CheckResult {
  cache: PatchNotesCache
  /** Posts new since the previous index of their section, newest first. */
  arrived: PatchNoteSummary[]
  /** The sentence for a check that failed part way, or null. */
  error: string | null
  /** How many requests were made, indexes included. */
  requests: number
}

export const UNREACHABLE = 'Could not reach everquestlegends.com. The posts below are the ones saved on this PC.'
export const UNREADABLE = 'everquestlegends.com answered, but not with news or patch notes this app can read.'
export const PARTIAL = 'everquestlegends.com answered only in part. Some of the posts below may not be the newest.'

async function fetchArticles(start: PatchNotesCache, deps: CheckDeps): Promise<{ cache: PatchNotesCache; error: string | null; requests: number }> {
  let cache = start
  let requests = 0
  for (const row of planArticleFetches(cache, deps.now())) {
    requests++
    let html: string
    try {
      html = await deps.fetchText(articleUrl(deps.origin, row.pageName, row.kind))
    } catch {
      return { cache: noteFailure(cache, deps.now()), error: UNREACHABLE, requests }
    }
    const article = parseArticle(html, row.pageName, { keepHref: deps.keepHref, now: deps.now() })
    cache = article === null ? noteUnreadable(cache, row.pageName, deps.now()) : applyArticle(cache, article)
    await deps.progress(cache)
  }
  return { cache, error: null, requests }
}

function newestFirst(rows: PatchNoteSummary[]): PatchNoteSummary[] {
  return [...rows].sort((a, b) => b.postedAt - a.postedAt || a.pageName.localeCompare(b.pageName))
}

/** One check, start to finish. Never throws: every failure is in the result. */
export async function runCheck(start: PatchNotesCache, deps: CheckDeps): Promise<CheckResult> {
  let cache = start
  let requests = 0
  let readable = 0
  let unreadableSection = false
  let missedSection = false
  const arrived: PatchNoteSummary[] = []
  for (const section of SECTIONS) {
    requests++
    let html: string
    try {
      html = await deps.fetchText(indexUrl(deps.origin, section))
    } catch {
      // Nothing read yet: the site is not answering, and the check is over.
      if (readable === 0) return { cache: noteFailure(cache, deps.now()), arrived: [], error: UNREACHABLE, requests }
      missedSection = true
      continue
    }
    const index = parseIndex(html, section)
    // An index with no posts at all is a page that changed shape; taking it in would empty the cache.
    if (index === null || index.length === 0) {
      unreadableSection = true
      continue
    }
    readable++
    const applied = applyIndex(cache, index, deps.now(), section)
    cache = applied.cache
    arrived.push(...applied.arrived)
    await deps.progress(cache)
  }
  if (readable === 0) return { cache: noteFailure(cache, deps.now()), arrived: [], error: UNREADABLE, requests }
  const rest = await fetchArticles(cache, deps)
  const error = rest.error ?? (missedSection ? PARTIAL : unreadableSection ? UNREADABLE : null)
  return { cache: rest.cache, arrived: newestFirst(arrived), error, requests: requests + rest.requests }
}

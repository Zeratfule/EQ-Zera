// patchNotesCache.test.mts — what is unread, what is new, what to fetch, and when to ask again
// (src/shared/patchNotes.ts). Pure: synthetic rows, a clock passed in, no files, no network.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_PATCH_NOTES_CACHE,
  MAX_ARTICLES_PER_CHECK,
  UNREADABLE_RETRY_MS,
  applyArticle,
  applyIndex,
  backoffMs,
  buildView,
  markRead,
  normalizeCache,
  noteFailure,
  noteUnreadable,
  noticeFor,
  planArticleFetches,
  shouldAutoCheck,
  unreadCount,
  type PatchNotesCache
} from '../src/shared/patchNotes'
import type { PatchNoteArticle, PatchNoteSummary } from '../src/shared/patchNotesParse'

const DAY = 86_400_000
const T0 = 1_800_000_000_000

/** `n` notes, newest first, one a day. */
function notes(n: number, newestAt = T0): PatchNoteSummary[] {
  return Array.from({ length: n }, (_, i) => ({
    pageName: `note-${String(n - i)}`,
    title: `Patch Notes ${String(n - i)}`,
    postedAt: newestAt - i * DAY,
    kind: 'patch' as const
  }))
}

function article(pageName: string): PatchNoteArticle {
  return { pageName, title: pageName, posted: null, body: [{ tag: 'p', children: [pageName] }], pictures: false, fetchedAt: T0 }
}

function withArticles(c: PatchNotesCache, names: string[]): PatchNotesCache {
  return names.reduce((acc, n) => applyArticle(acc, article(n)), c)
}

const state = { enabled: true, available: true, checking: false, error: null, notice: null }

test('the first index is a baseline: nothing arrives, and only the newest note is unread', () => {
  const { cache, arrived } = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(21), T0)
  assert.deepEqual(arrived, [])
  assert.equal(unreadCount(cache), 1)
  assert.equal(cache.read.includes('note-21'), false)
  assert.equal(cache.lastOkAt, T0)
})

test('a later index announces exactly the notes the previous one did not have', () => {
  const first = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(3), T0).cache
  const read = markRead(first, 'note-3')
  const next = applyIndex(read, notes(5, T0 + 2 * DAY), T0 + 2 * DAY)
  assert.deepEqual(next.arrived.map((x) => x.pageName), ['note-5', 'note-4'])
  assert.equal(unreadCount(next.cache), 2)
  assert.deepEqual(noticeFor(next.arrived), { pageName: 'note-5', title: 'Patch Notes 5', count: 2 })
  assert.equal(noticeFor([]), null)
})

test('the same index again announces nothing', () => {
  const first = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(4), T0).cache
  assert.deepEqual(applyIndex(first, notes(4), T0 + 1).arrived, [])
})

test('a note dropped from the index takes its article and read mark with it', () => {
  const first = withArticles(applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(3), T0).cache, ['note-1', 'note-2', 'note-3'])
  const shorter = notes(3).slice(0, 2)
  const next = applyIndex(first, shorter, T0 + 1).cache
  assert.deepEqual(Object.keys(next.articles).sort(), ['note-2', 'note-3'])
  assert.ok(!next.read.includes('note-1'))
})

const names = (rows: readonly PatchNoteSummary[]): string[] => rows.map((x) => x.pageName)

test('fetch plan: at most eight, newest first, then only what is missing plus the newest', () => {
  const c = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(21), T0).cache
  const plan = names(planArticleFetches(c, T0))
  assert.equal(MAX_ARTICLES_PER_CHECK, 8)
  assert.deepEqual(plan, ['note-21', 'note-20', 'note-19', 'note-18', 'note-17', 'note-16', 'note-15', 'note-14'])
  const after = withArticles(c, plan)
  // The newest is asked for again (the devs edit fresh notes); the rest continue down the list.
  assert.deepEqual(names(planArticleFetches(after, T0)), ['note-21', 'note-13', 'note-12', 'note-11', 'note-10', 'note-9', 'note-8', 'note-7'])
  const all = withArticles(c, notes(21).map((x) => x.pageName))
  assert.deepEqual(names(planArticleFetches(all, T0)), ['note-21'])
  assert.deepEqual(planArticleFetches(EMPTY_PATCH_NOTES_CACHE, T0), [])
})

/** `n` news posts, newest first, one a day, offset half a day from the notes. */
function news(n: number, newestAt = T0): PatchNoteSummary[] {
  return Array.from({ length: n }, (_, i) => ({
    pageName: `news-${String(n - i)}`,
    title: `News ${String(n - i)}`,
    postedAt: newestAt - DAY / 2 - i * DAY,
    kind: 'news' as const
  }))
}

test('SECTIONS: a news index leaves the patch notes alone, and the reverse', () => {
  const notesFirst = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(3), T0).cache
  const both = applyIndex(notesFirst, news(3), T0, 'news').cache
  assert.equal(both.index.length, 6)
  // Interleaved newest first, whatever the section.
  assert.deepEqual(names(both.index), ['note-3', 'news-3', 'note-2', 'news-2', 'note-1', 'news-1'])
  // Each section's first index is its own baseline: one unread each.
  assert.equal(unreadCount(both), 2)
  // A fresh patch-notes index does not drop the news rows.
  const again = applyIndex(both, notes(4, T0 + DAY), T0, 'notes')
  assert.equal(again.cache.index.filter((x) => x.kind === 'news').length, 3)
  assert.deepEqual(names(again.arrived), ['note-4'])
  // Rows of the wrong kind in a section's index are not taken in.
  assert.equal(applyIndex(both, news(5), T0, 'notes').cache.index.filter((x) => x.kind === 'news').length, 3)
})

test('SECTIONS: a page name the other section already lists is skipped, never doubled', () => {
  const c = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(2), T0).cache
  const clash = [{ pageName: 'note-2', title: 'Same name', postedAt: T0 + DAY, kind: 'news' as const }, ...news(1)]
  const next = applyIndex(c, clash, T0, 'news').cache
  assert.deepEqual(names(next.index).sort(), ['news-1', 'note-1', 'note-2'])
  assert.equal(next.index.find((x) => x.pageName === 'note-2')?.kind, 'patch')
})

test('fetch plan: the newest of EACH section is always asked for, even behind a long backlog', () => {
  const c = applyIndex(applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(20), T0).cache, news(20, T0 - 30 * DAY), T0, 'news').cache
  const plan = names(planArticleFetches(c, T0))
  assert.equal(plan.length, MAX_ARTICLES_PER_CHECK)
  assert.deepEqual(plan.slice(0, 2), ['note-20', 'news-20'])
  const kinds = planArticleFetches(c, T0).map((x) => x.kind)
  assert.ok(kinds.includes('news'))
})

test('fetch plan: a post that could not be read is left alone for a few days, then asked for again', () => {
  const c = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(4), T0).cache
  const broken = noteUnreadable(noteUnreadable(c, 'note-3', T0), 'note-4', T0)
  // Head or not, a resting post is skipped and the backlog behind it goes on.
  assert.deepEqual(names(planArticleFetches(broken, T0 + DAY)), ['note-2', 'note-1'])
  assert.deepEqual(names(planArticleFetches(broken, T0 + UNREADABLE_RETRY_MS)), ['note-4', 'note-3', 'note-2', 'note-1'])
  assert.equal(UNREADABLE_RETRY_MS, 3 * DAY)
  // A later good read clears the mark; an unlisted name is never recorded.
  assert.equal(has(applyArticle(broken, article('note-3')).unreadable, 'note-3'), false)
  assert.equal(noteUnreadable(c, 'nope', T0), c)
  // The view says so, for the detail pane.
  assert.equal(buildView(broken, state).rows.find((r) => r.pageName === 'note-3')?.unreadable, true)
  // A note dropped from the index takes its mark with it, and a stored mark is re-checked.
  assert.deepEqual(Object.keys(applyIndex(broken, notes(4).slice(1), T0).cache.unreadable), ['note-3'])
  const back = normalizeCache({ ...broken, unreadable: { 'note-3': T0, stranger: T0, 'note-2': 'soon' } })
  assert.deepEqual(back.unreadable, { 'note-3': T0 })
  assert.deepEqual(normalizeCache({ index: [] }).unreadable, {})
})

test('a page named like an Object.prototype key is never mistaken for a downloaded one', () => {
  const rows = [{ pageName: 'constructor', title: 'C', postedAt: T0, kind: 'news' as const }]
  const c = applyIndex(EMPTY_PATCH_NOTES_CACHE, rows, T0, 'news').cache
  assert.equal(buildView(c, state).rows[0].downloaded, false)
  assert.deepEqual(names(planArticleFetches(c, T0)), ['constructor'])
})

const has = (r: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(r, k)

test('an article for a note that is not in the index is not kept', () => {
  const c = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(2), T0).cache
  assert.equal(applyArticle(c, article('note-99')), c)
})

test('mark read: one, all, and an unknown name changes nothing', () => {
  const c = applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(3, T0), T0).cache
  const later = applyIndex(c, notes(5, T0 + 2 * DAY), T0).cache
  assert.equal(unreadCount(later), 3)
  assert.equal(unreadCount(markRead(later, 'note-5')), 2)
  assert.equal(markRead(later, 'nope'), later)
  assert.equal(markRead(markRead(later, 'note-5'), 'note-5').read.length, markRead(later, 'note-5').read.length)
  assert.equal(unreadCount(markRead(later, null)), 0)
})

test('backoff doubles from ten minutes and stops at twelve hours', () => {
  assert.equal(backoffMs(0), 0)
  assert.equal(backoffMs(1), 10 * 60_000)
  assert.equal(backoffMs(3), 40 * 60_000)
  assert.equal(backoffMs(30), 12 * 60 * 60_000)
  const failed = noteFailure(noteFailure(EMPTY_PATCH_NOTES_CACHE, T0), T0)
  assert.equal(failed.failures, 2)
  assert.equal(shouldAutoCheck(failed, T0 + 19 * 60_000), false)
  assert.equal(shouldAutoCheck(failed, T0 + 20 * 60_000), true)
  assert.equal(shouldAutoCheck(EMPTY_PATCH_NOTES_CACHE, T0), true)
  // A good check clears the record.
  assert.equal(applyIndex(failed, notes(1), T0).cache.failures, 0)
})

test('a cache read back from disk is re-checked field by field', () => {
  assert.deepEqual(normalizeCache(null), EMPTY_PATCH_NOTES_CACHE)
  assert.deepEqual(normalizeCache('garbage'), EMPTY_PATCH_NOTES_CACHE)
  const raw = {
    v: 1,
    index: [
      { pageName: 'note-1', title: 'One', postedAt: T0 - DAY, kind: 'patch' },
      { pageName: '../evil', title: 'Evil', postedAt: T0, kind: 'patch' },
      { pageName: 'note-2', title: 'Two', postedAt: T0, kind: 'hotfix' }
    ],
    articles: {
      'note-1': { title: 'One', body: [{ tag: 'script', children: ['x'] }, { tag: 'p', children: ['ok'] }], fetchedAt: 5 },
      '../evil': { title: 'Evil', body: [] },
      stranger: { title: 'Not listed', body: [] }
    },
    read: ['note-1', 'note-1', 'stranger', 7],
    lastOkAt: 'yesterday',
    failures: -3,
    lastFailureAt: null
  }
  const c = normalizeCache(raw)
  assert.deepEqual(c.index.map((x) => x.pageName), ['note-2', 'note-1'])
  // An article cached before `pictures` existed reads as having none.
  assert.equal(c.articles['note-1'].pictures, false)
  // A stored news row keeps its kind; an unknown kind reads as a patch.
  const kinds = normalizeCache({ index: [{ pageName: 'n', title: 'N', postedAt: T0, kind: 'news' }, { pageName: 'm', title: 'M', postedAt: T0 - 1, kind: 'bogus' }] })
  assert.deepEqual(kinds.index.map((x) => x.kind), ['news', 'patch'])
  assert.deepEqual(Object.keys(c.articles), ['note-1'])
  assert.deepEqual(c.articles['note-1'].body, [{ tag: 'p', children: ['ok'] }])
  assert.deepEqual(c.read, ['note-1'])
  assert.equal(c.lastOkAt, null)
  assert.equal(c.failures, 0)
})

test('the view: rows newest first, read and downloaded flags, links to the real site', () => {
  const c = withArticles(applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(3), T0).cache, ['note-3'])
  const v = buildView(c, state)
  assert.deepEqual(v.rows.map((r) => [r.pageName, r.read, r.downloaded]), [
    ['note-3', false, true],
    ['note-2', true, false],
    ['note-1', true, false]
  ])
  assert.equal(v.rows[0].url, 'https://www.everquestlegends.com/patch-notes/note-3')
  assert.equal(v.unread, 1)
  assert.equal(v.lastOkAt, T0)
})

test('the view: each list filter arrives already cut, with its own unread count', () => {
  const c = applyIndex(applyIndex(EMPTY_PATCH_NOTES_CACHE, notes(3), T0).cache, news(2), T0, 'news').cache
  const v = buildView(c, state)
  assert.deepEqual(names(v.lists.all.rows), names(v.rows))
  assert.deepEqual(names(v.lists.news.rows), ['news-2', 'news-1'])
  assert.deepEqual(names(v.lists.notes.rows), ['note-3', 'note-2', 'note-1'])
  assert.deepEqual([v.lists.all.unread, v.lists.news.unread, v.lists.notes.unread], [2, 1, 1])
  assert.equal(v.lists.news.rows[0].url, 'https://www.everquestlegends.com/news/news-2')
})

test('a note shows the day its title states, in every time zone (the Sep 29 note read as Sep 28)', async () => {
  const { noteDay } = await import('../src/shared/patchNotes')
  const opts: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }
  const show = (title: string, epochSec: number): string => new Date(noteDay(title, epochSec * 1000)).toLocaleDateString('en-US', opts)
  // start_date_epoch 1790643600 is 2026-09-29 01:00 UTC: Sep 28 in every US time zone.
  assert.equal(show('Hotfix Patch Notes - September 29, 2026', 1790643600), 'Sep 29, 2026')
  assert.equal(show('Patch Notes - November 10, 2026', 1794337200), 'Nov 10, 2026')
  // No date in the title: the epoch's own UTC day.
  assert.equal(show('EQL Patch Notes', 1790643600), 'Sep 29, 2026')
})

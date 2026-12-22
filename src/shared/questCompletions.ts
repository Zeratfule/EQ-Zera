// questCompletions.ts — THE COMPLETED-QUESTS RECORD (EQ Zera, 1.31.19): every catalog quest this
// character has finished, for the completionists.
//
// WHY NOT THE TRACKER'S `doneAt`. A pin's completion note only exists while the quest is pinned
// (shared/questPins.ts): unpinning drops it, and the tracker is capped at MAX_QUEST_PINS. A
// completion record has to outlive both, so it is its own per-character list, keyed by wiki page.
//
// TWO SOURCES, KEPT APART. `log`: the turn-in ledger put the last required item into the giver's
// hands (shared/questProgress.ts), recorded by the always-mounted completion watch, including the
// history the startup replay folds (that is the backfill). `manual`: the player said so, for the
// quests the log cannot see (no required items listed, a plural the log never prints, a hail-only
// quest).
//
// UNMARKING IS A STATEMENT TOO. Un-marking a quest the log keeps re-deriving would be undone on the
// next launch, so it leaves a `cleared` row behind: the log recorder skips cleared pages, and only
// the player's own "mark complete" lifts it.
//
// PURE, AND A FIXED POINT: `sanitizeQuestCompletions` runs at the IPC handler and on the store read,
// so `sanitize(sanitize(x))` equals `sanitize(x)`. The folds return the SAME array when nothing
// changed, so the recorder can tell "no write needed" by identity.

export type QuestCompletionSource = 'log' | 'manual'

export interface QuestCompletion {
  /** catalog wiki page title, the key the whole catalog uses */
  page: string
  /** when it was completed (EQ's clock for a log completion; the click for a manual one) */
  doneAt?: number
  by: QuestCompletionSource
  /** the player un-marked it: not complete, and the log recorder leaves it alone */
  cleared?: true
}

export type QuestCompletions = QuestCompletion[]

/** A guard on renderer-supplied input, far above the catalog's size (919 + growth). */
export const MAX_QUEST_COMPLETIONS = 5000

const MAX_PAGE_CHARS = 200

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function stamp(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return undefined
  return Math.floor(v)
}

function cleanPage(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, MAX_PAGE_CHARS) : ''
}

function readCompletion(value: unknown): QuestCompletion | null {
  if (!isRecord(value)) return null
  const page = cleanPage(value.page)
  if (page === '') return null
  const by: QuestCompletionSource = value.by === 'manual' ? 'manual' : 'log'
  const out: QuestCompletion = { page, by }
  const doneAt = stamp(value.doneAt)
  if (doneAt !== undefined) out.doneAt = doneAt
  if (value.cleared === true) out.cleared = true
  return out
}

/** Clean a whole record: deduped by page (first wins), capped. Strips bad rows, never rejects. */
export function sanitizeQuestCompletions(value: unknown): QuestCompletions {
  if (!Array.isArray(value)) return []
  const out: QuestCompletions = []
  const seen = new Set<string>()
  for (const raw of value) {
    const row = readCompletion(raw)
    if (!row || seen.has(row.page)) continue
    seen.add(row.page)
    out.push(row)
    if (out.length >= MAX_QUEST_COMPLETIONS) break
  }
  return out
}

/** The row for a page, or undefined. */
export function completionOf(list: readonly QuestCompletion[], page: string): QuestCompletion | undefined {
  for (const row of list) if (row.page === page) return row
  return undefined
}

/** Is this page recorded complete (and not un-marked)? */
export function isCompleted(list: readonly QuestCompletion[], page: string): boolean {
  const row = completionOf(list, page)
  return row !== undefined && row.cleared !== true
}

/** One log-detected completion to record. */
export interface LogCompletion {
  page: string
  doneAt?: number
}

/**
 * Record what the log says is complete. A page already recorded keeps its row (the FIRST instant,
 * and a manual mark is not demoted to `log`), except that a known instant fills in a missing one.
 * A page the player un-marked is skipped. Returns the input array itself when nothing changed.
 */
export function recordLogCompletions(list: QuestCompletions, found: readonly LogCompletion[]): QuestCompletions {
  const out: QuestCompletions = [...list]
  const at = new Map<string, number>()
  for (let i = 0; i < out.length; i++) at.set(out[i].page, i)
  let changed = false
  for (const f of found) {
    if (recordOne(out, at, cleanPage(f.page), stamp(f.doneAt))) changed = true
  }
  return changed ? out : list
}

/** Fold one log completion into `out` (indexed by `at`). True when it changed anything. */
function recordOne(out: QuestCompletions, at: Map<string, number>, page: string, doneAt: number | undefined): boolean {
  if (page === '') return false
  const i = at.get(page)
  if (i === undefined) {
    if (out.length >= MAX_QUEST_COMPLETIONS) return false
    at.set(page, out.length)
    out.push(doneAt === undefined ? { page, by: 'log' } : { page, by: 'log', doneAt })
    return true
  }
  const cur = out[i]
  // A known instant only fills a missing one; an un-marked page is the player's to lift.
  if (cur.cleared === true || cur.doneAt !== undefined || doneAt === undefined) return false
  out[i] = { ...cur, doneAt }
  return true
}

/** The player marks a quest complete. Lifts an un-mark; an existing completion keeps its date. */
export function markCompleted(list: readonly QuestCompletion[], page: string, now: number): QuestCompletions {
  const clean = sanitizeQuestCompletions(list)
  const p = cleanPage(page)
  if (p === '') return clean
  const cur = completionOf(clean, p)
  if (cur && cur.cleared !== true) return clean
  const row: QuestCompletion = { page: p, by: 'manual' }
  const when = stamp(now)
  if (when !== undefined) row.doneAt = when
  if (!cur) return clean.length >= MAX_QUEST_COMPLETIONS ? clean : [...clean, row]
  return clean.map((r) => (r.page === p ? row : r))
}

/** The player un-marks a quest: it stays recorded as `cleared` so the log does not re-add it. */
export function unmarkCompleted(list: readonly QuestCompletion[], page: string): QuestCompletions {
  const clean = sanitizeQuestCompletions(list)
  const p = cleanPage(page)
  const cur = completionOf(clean, p)
  if (!cur || cur.cleared === true) return clean
  return clean.map((r) => (r.page === p ? { page: p, by: r.by, cleared: true as const } : r))
}

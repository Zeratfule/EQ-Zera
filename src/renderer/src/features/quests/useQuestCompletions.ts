// quests/useQuestCompletions.ts — the COMPLETED-QUESTS record in the renderer (EQ Zera 1.31.19).
//
// The useQuestPins.ts shape exactly, and for its reasons: one document in module scope that every
// surface reads through `useSyncExternalStore` (the quest page's Mark complete button, the Completed
// view, the always-mounted completion watch), optimistic whole-document writes, a character switch
// drops and re-reads, an `onProgress` push re-reads, and a read that left before a local edit is
// dropped. Edits are refused until the first read SUCCEEDS, because the document is written whole
// and an edit folded over the empty placeholder would overwrite the stored record.

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import {
  markCompleted,
  recordLogCompletions,
  unmarkCompleted,
  type LogCompletion,
  type QuestCompletions
} from '../../../../shared/questCompletions'

const EMPTY: QuestCompletions = []

interface Snapshot {
  list: QuestCompletions
  ready: boolean
}

let snapshot: Snapshot = { list: EMPTY, ready: false }
const listeners = new Set<() => void>()
let generation = 0
let writes = 0
let loading = false
let watching = false
/** Log completions seen before the first read settled; recorded the moment it does. */
let pendingLog: LogCompletion[] = []

function emit(next: Snapshot): void {
  snapshot = next
  for (const listener of [...listeners]) listener()
}

function load(force: boolean): void {
  if (loading || (!force && snapshot.ready)) return
  loading = true
  const mine = generation
  const seenWrites = writes
  void window.eq
    .getQuestCompletions()
    .then((loaded) => {
      if (mine !== generation || seenWrites !== writes) return
      emit({ list: loaded, ready: true })
      if (pendingLog.length > 0) {
        const found = pendingLog
        pendingLog = []
        apply((prev) => recordLogCompletions(prev, found))
      }
    })
    .catch(() => {
      /* a failed read is not a read: stay not-ready, the next push or mount retries */
    })
    .finally(() => {
      if (mine === generation) loading = false
    })
}

function watch(): void {
  if (watching) return
  watching = true
  window.eq.onCharacter(() => {
    generation += 1
    loading = false
    pendingLog = []
    emit({ list: EMPTY, ready: false })
    load(false)
  })
  window.eq.onProgress(() => {
    load(true)
  })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): Snapshot {
  return snapshot
}

/** The one write path. A fold that hands back the same array changed nothing, so nothing is sent. */
function apply(edit: (prev: QuestCompletions) => QuestCompletions): void {
  if (!snapshot.ready) return
  const next = edit(snapshot.list)
  if (next === snapshot.list) return
  writes += 1
  const mine = writes
  const gen = generation
  emit({ list: next, ready: true })
  void window.eq
    .setQuestCompletions(next)
    .then((stored) => {
      if (gen !== generation || mine !== writes) return
      emit({ list: stored, ready: true })
    })
    .catch(() => {
      /* main never rejects; the next read reconciles */
    })
}

function mark(page: string): void {
  apply((prev) => markCompleted(prev, page, Date.now()))
}

function unmark(page: string): void {
  apply((prev) => unmarkCompleted(prev, page))
}

/**
 * Record what the log says is complete (the completion watch's door). Before the first read
 * settles the batch is held, not dropped: the startup replay usually lands before the store read.
 */
export function recordLogQuestCompletions(found: readonly LogCompletion[]): void {
  if (found.length === 0) return
  startQuestCompletions()
  if (!snapshot.ready) {
    pendingLog = [...pendingLog, ...found]
    return
  }
  apply((prev) => recordLogCompletions(prev, found))
}

export interface QuestCompletionsApi {
  /** The player marks a quest complete (lifts an earlier un-mark). */
  mark: (page: string) => void
  /** The player un-marks it; the log will not re-add it. */
  unmark: (page: string) => void
  ready: boolean
}

/** Subscribe to main's pushes (once) and read the store (once). */
export function startQuestCompletions(): void {
  watch()
  load(false)
}

/** The character's completed-quests record. One document, however many surfaces mount this. */
export function useQuestCompletions(): [QuestCompletions, QuestCompletionsApi] {
  const snap = useSyncExternalStore(subscribe, getSnapshot)
  useEffect(() => {
    startQuestCompletions()
  }, [])
  return useMemo(() => [snap.list, { mark, unmark, ready: snap.ready }], [snap])
}

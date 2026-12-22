// completedQuestStats.ts — the Quests tab's COMPLETED view, its pure half (EQ Zera 1.31.19): the
// counts and the filtered list, over the catalog and the completed-quests record. No React, so
// `tests/completedQuests.test.mts` runs it over the real catalog.

import type { QuestEntry } from '../../../../shared/questTypes'
import type { QuestCompletion } from '../../../../shared/questCompletions'
import { questOpenTo } from '../../../../shared/questIndex'
import { questEra } from '../../../../shared/questEra'
import { ERA_ORDER, type Era } from '../../../../shared/planner/era'

/** The expansion filter: an era, the quests no witness dates, or everything. */
export type EraFilter = Era | 'unknown' | ''
/** Which half of the catalog the list shows. */
export type DoneFilter = 'done' | 'todo' | 'all'

export interface CompletedFilter {
  done: DoneFilter
  era: EraFilter
  zone: string
  /** the class loadout to narrow to; empty = any class */
  classes: readonly string[]
}

export interface CompletedRow {
  quest: QuestEntry
  era: Era | null
  /** the record's row when the quest is complete (never a cleared one) */
  done?: QuestCompletion
}

export interface Tally {
  done: number
  total: number
}

/** page -> its completion, un-marked rows left out. Built once per record. */
export type DoneIndex = ReadonlyMap<string, QuestCompletion>

export function doneIndex(record: readonly QuestCompletion[]): DoneIndex {
  const out = new Map<string, QuestCompletion>()
  for (const row of record) if (row.cleared !== true && !out.has(row.page)) out.set(row.page, row)
  return out
}

function tally(quests: Iterable<QuestEntry>, done: DoneIndex): Tally {
  const t: Tally = { done: 0, total: 0 }
  for (const q of quests) {
    t.total++
    if (done.has(q.page)) t.done++
  }
  return t
}

/** The headline and the per-expansion tallies, in release order, "unknown" last when present. */
export function completionSummary(catalog: readonly QuestEntry[], done: DoneIndex): { overall: Tally; byEra: { era: Era | 'unknown'; tally: Tally }[] } {
  const groups = new Map<Era | 'unknown', QuestEntry[]>()
  for (const q of catalog) {
    const k = questEra(q) ?? 'unknown'
    const list = groups.get(k) ?? []
    list.push(q)
    groups.set(k, list)
  }
  const byEra: { era: Era | 'unknown'; tally: Tally }[] = []
  for (const k of [...ERA_ORDER, 'unknown'] as const) {
    const list = groups.get(k)
    if (list) byEra.push({ era: k, tally: tally(list, done) })
  }
  return { overall: tally(catalog, done), byEra }
}

/** done / total per start zone, for the zone menu. */
export function zoneTallies(catalog: readonly QuestEntry[], done: DoneIndex): Map<string, Tally> {
  const out = new Map<string, Tally>()
  for (const q of catalog) {
    if (!q.startZone) continue
    const t = out.get(q.startZone) ?? { done: 0, total: 0 }
    t.total++
    if (done.has(q.page)) t.done++
    out.set(q.startZone, t)
  }
  return out
}

/** done / total over the quests open to a class loadout (any class when `classes` is empty). */
export function classTally(catalog: readonly QuestEntry[], done: DoneIndex, classes: readonly string[]): Tally {
  const t: Tally = { done: 0, total: 0 }
  for (const q of catalog) {
    if (classes.length > 0 && !questOpenTo(q, classes)) continue
    t.total++
    if (done.has(q.page)) t.done++
  }
  return t
}

/** Does a quest pass the zone, class and expansion filters? */
function passes(q: QuestEntry, era: Era | null, f: CompletedFilter): boolean {
  if (f.zone !== '' && q.startZone !== f.zone) return false
  if (f.classes.length > 0 && !questOpenTo(q, f.classes)) return false
  return f.era === '' || (era ?? 'unknown') === f.era
}

function wanted(done: QuestCompletion | undefined, f: DoneFilter): boolean {
  if (f === 'done') return done !== undefined
  if (f === 'todo') return done === undefined
  return true
}

/** Completed first, newest first (a dated completion before an undated one); then by name. */
function byRecency(a: CompletedRow, b: CompletedRow): number {
  const da = a.done ? (a.done.doneAt ?? 0) : -1
  const db = b.done ? (b.done.doneAt ?? 0) : -1
  if (da !== db) return db - da
  return a.quest.name.localeCompare(b.quest.name, 'en')
}

/** The list: the catalog through the filters, completed quests newest first, the rest by name. */
export function completedRows(catalog: readonly QuestEntry[], done: DoneIndex, f: CompletedFilter): CompletedRow[] {
  const rows: CompletedRow[] = []
  for (const q of catalog) {
    const era = questEra(q)
    if (!passes(q, era, f)) continue
    const row = done.get(q.page)
    if (!wanted(row, f.done)) continue
    rows.push(row ? { quest: q, era, done: row } : { quest: q, era })
  }
  rows.sort(byRecency)
  return rows
}

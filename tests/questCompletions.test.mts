// The completed-quests record (shared/questCompletions.ts), the quest expansion tag
// (shared/questEra.ts) and the Completed view's pure half (features/quests/completedQuestStats.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isCompleted,
  markCompleted,
  recordLogCompletions,
  sanitizeQuestCompletions,
  unmarkCompleted,
  MAX_QUEST_COMPLETIONS,
  type QuestCompletions
} from '../src/shared/questCompletions.ts'
import { questEra } from '../src/shared/questEra.ts'
import {
  classTally,
  completedRows,
  completionSummary,
  doneIndex,
  zoneTallies
} from '../src/renderer/src/features/quests/completedQuestStats.ts'
import questsJson from '../src/renderer/src/data/eqlegends/quests.json' with { type: 'json' }
import type { QuestData, QuestEntry } from '../src/shared/types.ts'

const CATALOG = (questsJson as unknown as QuestData).quests

test('sanitize: strips junk, dedupes by page (first wins), and is a fixed point', () => {
  const raw = [
    { page: ' A ', by: 'log', doneAt: 5.7 },
    { page: 'A', by: 'manual', doneAt: 9 },
    { page: '', by: 'log' },
    'junk',
    { page: 'B', by: 'weird', doneAt: -3, cleared: 'yes' },
    { page: 'C', by: 'manual', cleared: true }
  ]
  const once = sanitizeQuestCompletions(raw)
  assert.deepEqual(once, [
    { page: 'A', by: 'log', doneAt: 5 },
    { page: 'B', by: 'log' },
    { page: 'C', by: 'manual', cleared: true }
  ])
  assert.deepEqual(sanitizeQuestCompletions(once), once)
  assert.deepEqual(sanitizeQuestCompletions('nope'), [])
  const many = Array.from({ length: MAX_QUEST_COMPLETIONS + 10 }, (_, i) => ({ page: `Q${String(i)}`, by: 'log' }))
  assert.equal(sanitizeQuestCompletions(many).length, MAX_QUEST_COMPLETIONS)
})

test('log recording: adds new pages, keeps the first instant, fills a missing one, returns the same array when idle', () => {
  const start: QuestCompletions = [{ page: 'A', by: 'manual', doneAt: 100 }, { page: 'B', by: 'log' }]
  const next = recordLogCompletions(start, [
    { page: 'A', doneAt: 50 }, // already done (manual): untouched, not demoted to log
    { page: 'B', doneAt: 70 }, // undated: gets the log's instant
    { page: 'C', doneAt: 80 },
    { page: 'D' }
  ])
  assert.deepEqual(next, [
    { page: 'A', by: 'manual', doneAt: 100 },
    { page: 'B', by: 'log', doneAt: 70 },
    { page: 'C', by: 'log', doneAt: 80 },
    { page: 'D', by: 'log' }
  ])
  assert.equal(recordLogCompletions(next, [{ page: 'A', doneAt: 1 }, { page: 'C', doneAt: 2 }]), next)
  assert.equal(recordLogCompletions(next, []), next)
})

test('un-marking sticks: the log does not re-add a cleared page, and only a manual mark lifts it', () => {
  let list: QuestCompletions = recordLogCompletions([], [{ page: 'A', doneAt: 10 }])
  assert.ok(isCompleted(list, 'A'))
  list = unmarkCompleted(list, 'A')
  assert.equal(isCompleted(list, 'A'), false)
  assert.deepEqual(list, [{ page: 'A', by: 'log', cleared: true }])
  assert.equal(recordLogCompletions(list, [{ page: 'A', doneAt: 10 }]), list)
  list = markCompleted(list, 'A', 500)
  assert.deepEqual(list, [{ page: 'A', by: 'manual', doneAt: 500 }])
  // Marking an already-complete quest keeps its row.
  assert.deepEqual(markCompleted(list, 'A', 900), list)
  // Un-marking something never recorded is a no-op.
  assert.deepEqual(unmarkCompleted(list, 'Z'), list)
})

test('quest era: the page banner wins, the start zone is the fallback, nothing is guessed', () => {
  assert.equal(questEra({ eraTag: 'Kunark', startZone: 'Qeynos Hills' }), 'kunark')
  assert.equal(questEra({ eraTag: 'Epics' }), 'kunark')
  assert.equal(questEra({ eraTag: 'Temple' }), 'classic')
  assert.equal(questEra({ eraTag: 'Unknown', startZone: 'Cabilis East' }), 'kunark')
  assert.equal(questEra({}), null)
  assert.equal(questEra({ startZone: 'Not A Real Zone' }), null)
})

test('the committed catalog: nearly every quest has an expansion, from its page or its zone', () => {
  let dated = 0
  let tagged = 0
  for (const q of CATALOG) {
    if (questEra(q) !== null) dated++
    if (q.eraTag) tagged++
  }
  assert.ok(tagged >= 700, `only ${String(tagged)} quest pages carry an era tag`)
  assert.ok(dated / CATALOG.length > 0.95, `only ${String(dated)} of ${String(CATALOG.length)} quests have an expansion`)
})

test('Completed view: tallies and rows over the real catalog', () => {
  const [a, b, c] = CATALOG
  const record: QuestCompletions = [
    { page: a.page, by: 'log', doneAt: 100 },
    { page: b.page, by: 'manual', doneAt: 300 },
    { page: c.page, by: 'log', cleared: true }
  ]
  const done = doneIndex(record)
  const sum = completionSummary(CATALOG, done)
  assert.deepEqual(sum.overall, { done: 2, total: CATALOG.length })
  assert.equal(sum.byEra.reduce((n, e) => n + e.tally.total, 0), CATALOG.length)
  assert.equal(sum.byEra.reduce((n, e) => n + e.tally.done, 0), 2)
  const rows = completedRows(CATALOG, done, { done: 'done', era: '', zone: '', classes: [] })
  assert.deepEqual(rows.map((r) => r.quest.page), [b.page, a.page]) // newest first
  const todo = completedRows(CATALOG, done, { done: 'todo', era: '', zone: '', classes: [] })
  assert.equal(todo.length, CATALOG.length - 2)
  assert.ok(todo.some((r) => r.quest.page === c.page), 'an un-marked quest is not done')
  assert.equal(classTally(CATALOG, done, []).total, CATALOG.length)
  let zoned = 0
  for (const t of zoneTallies(CATALOG, done).values()) zoned += t.total
  assert.equal(zoned, CATALOG.filter((q: QuestEntry) => q.startZone).length)
  const kunark = completedRows(CATALOG, done, { done: 'all', era: 'kunark', zone: '', classes: [] })
  assert.ok(kunark.length > 50 && kunark.every((r) => r.era === 'kunark'))
})

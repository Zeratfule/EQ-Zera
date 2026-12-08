// THE EPIC GUIDES LIST (Rulers of Kunark, 2026-12-08): one row per class, its "<Class> Epic Quest"
// page when the wiki has one, and an honest "no guide yet" when it does not.
//
// Every class is listed, including the ones without a page, because the question a player brings
// is "where is MY epic", and a missing row would read as the app losing it. The character's own
// classes come first, the rest in the catalog's class order. Pure: the tab hands it the catalog and
// the resolved loadout.

import type { QuestEntry } from '@shared/types'
import { CLASS_NAMES, canonicalClass, type ClassName } from '../../../../shared/questIndex'

export interface EpicGuideRow {
  cls: ClassName
  /** the class's epic quest page, or null when the wiki has none yet */
  quest: QuestEntry | null
  /** one of this character's resolved classes */
  mine: boolean
}

/** "Shadow Knight Epic Quest" -> Shadow Knight; anything else -> null. */
export function epicClassOf(page: string): ClassName | null {
  const m = /^(.+?)\s+epic quest$/i.exec(page.trim())
  return m ? canonicalClass(m[1]) : null
}

/** Every class's epic guide, the character's classes first. */
export function epicGuides(catalog: readonly QuestEntry[], myClasses: readonly string[]): EpicGuideRow[] {
  const byClass = new Map<ClassName, QuestEntry>()
  for (const q of catalog) {
    const cls = epicClassOf(q.page)
    if (cls !== null && !byClass.has(cls)) byClass.set(cls, q)
  }
  const mine = new Set<ClassName>()
  for (const c of myClasses) {
    const cls = canonicalClass(c)
    if (cls !== null) mine.add(cls)
  }
  const first: EpicGuideRow[] = []
  const rest: EpicGuideRow[] = []
  for (const cls of CLASS_NAMES) {
    const row: EpicGuideRow = { cls, quest: byClass.get(cls) ?? null, mine: mine.has(cls) }
    ;(row.mine ? first : rest).push(row)
  }
  return [...first, ...rest]
}

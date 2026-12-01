// questUseLink.ts — WHERE A "USED IN QUEST" CHIP GOES WHEN YOU CLICK IT (owner, 2026-12-01: "quest
// lines should be clickable to take you to the appropriate quest").
//
// An `ItemQuestUse` names its quest three ways depending on who said it:
//   * 'quests' — built FROM the quest catalog, so `page` is a catalog page title by construction;
//   * 'posky'  — the Plane of Sky dataset, `quest` spelled `<Class> · <quest name>`, which is the
//                Sky tracker's own quest identity (`features/posky/keys.ts questKey`);
//   * 'wiki'   — the item page's `|relatedquests`, a free wiki link: `page` is whatever the item
//                page linked (often the catalog page, sometimes a section anchor like
//                `Plane of Sky#Bard Tests`, sometimes an NPC or a zone).
//
// This module answers "which page of THIS app shows that quest", or null. It never guesses: a
// target exists only when a mechanical spelling of the use (case, underscores, whitespace, a
// `#section` anchor, a ` Quest`/` Quests`/` (Quest)` suffix) is EXACTLY a catalog page/name or a
// Sky quest name. A use that names an NPC or a zone stays a plain chip, never a link to the wrong
// quest.

import type { ItemQuestUse, PoskyData, QuestData } from './types'

/** The Quests tab on a catalog page, or the Sky tracker on one of its quests. */
export type QuestUseTarget = { kind: 'quests'; page: string } | { kind: 'posky'; key: string }

export interface QuestLinkIndex {
  /** folded spelling (page or display name) → catalog page title */
  catalog: ReadonlyMap<string, string>
  /** folded Sky quest name, and folded `<class> · <name>`, → the tracker's quest key */
  posky: ReadonlyMap<string, string>
}

/** Case, underscores and runs of whitespace are not part of a title. */
export function foldQuestTitle(s: string): string {
  return s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * Every spelling worth trying for one title, most literal first: the title, then without a
 * ` Quest`/` Quests`/` (Quest)` suffix. A `#section` anchor is NOT stripped here: the page before
 * the anchor is a bigger page than the quest (`Plane of Sky#Bard Tests`), so it is tried last of
 * all, by `questUseTarget`, after the quest's own name had its chance.
 */
function spellings(title: string): string[] {
  const folded = foldQuestTitle(title)
  if (folded === '') return []
  const bare = folded.replace(/\s*\((?:quest|quests)\)$/, '').replace(/\s+quests?$/, '')
  return bare !== folded && bare !== '' ? [folded, bare] : [folded]
}

/** `Page#Section` → `Page`; undefined when the title carries no anchor. */
function anchorPage(title: string | undefined): string | undefined {
  const i = (title ?? '').indexOf('#')
  return i > 0 ? (title ?? '').slice(0, i) : undefined
}

/** The Sky tracker's quest key, the same spelling as `features/posky/keys.ts`. */
export function poskyQuestKey(className: string, name: string): string {
  return `${className}::${name}`
}

/** Build the index once over the two bundled catalogs. First writer wins, like every repo index. */
export function buildQuestLinkIndex(quests: QuestData, posky?: PoskyData): QuestLinkIndex {
  const catalog = new Map<string, string>()
  for (const q of quests.quests) {
    for (const s of [q.page, q.name]) {
      const k = foldQuestTitle(s ?? '')
      if (k !== '' && !catalog.has(k)) catalog.set(k, q.page)
    }
  }
  const sky = new Map<string, string>()
  for (const q of posky?.quests ?? []) {
    const key = poskyQuestKey(q.className, q.name)
    for (const s of [q.name, `${q.className} · ${q.name}`]) {
      const k = foldQuestTitle(s)
      if (k !== '' && !sky.has(k)) sky.set(k, key)
    }
  }
  return { catalog, posky: sky }
}

function catalogTarget(titles: (string | undefined)[], idx: QuestLinkIndex): QuestUseTarget | null {
  for (const t of titles) {
    for (const s of spellings(t ?? '')) {
      const page = idx.catalog.get(s)
      if (page !== undefined) return { kind: 'quests', page }
    }
  }
  return null
}

function poskyTarget(titles: (string | undefined)[], idx: QuestLinkIndex): QuestUseTarget | null {
  for (const t of titles) {
    const key = idx.posky.get(foldQuestTitle(t ?? ''))
    if (key !== undefined) return { kind: 'posky', key }
  }
  return null
}

/**
 * Where this quest use opens, or null when no page of the app shows it. A Sky use goes to the
 * tracker; everything else prefers the Quests catalog and falls back to the tracker only when the
 * wiki named a Sky test the catalog does not carry (`Bard Test of Brass` → `Plane of Sky#Bard Tests`).
 */
export function questUseTarget(u: ItemQuestUse, idx: QuestLinkIndex): QuestUseTarget | null {
  if (u.source === 'posky') return poskyTarget([u.quest], idx)
  return (
    catalogTarget([u.page, u.quest], idx) ??
    poskyTarget([u.quest], idx) ??
    catalogTarget([anchorPage(u.page)], idx)
  )
}

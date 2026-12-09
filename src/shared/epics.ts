// THE EPICS TAB'S SHARED LOGIC (EQ Zera, Rulers of Kunark, 2026-12-09).
//
// Rulers of Kunark opened the class epics (1.0) for all 16 classes on 2026-12-08. The Epics tab shows
// one class at a time: the epic weapon, where the quest starts, the wiki walkthrough as a checklist
// (the Quests tab's own progress store, so a tick in one tab is a tick in the other), the key items,
// and links out to the guides.
//
// EQPROGRESSION.COM IS LINKED, NEVER COPIED. It is a third-party site with its own guide text; this
// file holds only the URL of each class's epic 1.0 page and the epic weapon's NAME (a game fact, also
// the wiki's). Nothing of the guides themselves is stored, scraped or paraphrased anywhere in the app.
//
// Pure, no renderer imports: tests/epics.test.mts drives it under node.

import type { QuestEntry } from './types'
import { CLASS_NAMES, canonicalClass, questItemKey, type ClassName } from './questIndex'

export interface EpicFacts {
  /** the epic 1.0 weapon (or weapons, for the classes that end with two or three) */
  weapons: readonly string[]
  /** this class's epic 1.0 guide on eqprogression.com */
  guideUrl: string
}

/** The index of every class's epic, for a class whose own page goes missing one day. */
export const EQPROGRESSION_EPICS_INDEX = 'https://www.eqprogression.com/epic-1-0-usefulness-duration/'

/**
 * Per class: the epic weapon and the eqprogression.com guide.
 *
 * VERIFIED 2026-12-09: every URL was read off that class's "<class>-class-guides" page on
 * eqprogression.com and fetched (HTTP 200, title "<Class> 1.0 Epic Guide - <weapon>"). The weapon
 * names are the ones those titles and the wiki's reward lists give. Note the two slugs that break
 * the pattern (Berserker's "-epic-guide", Cleric's "cleric-epic-1-0"): they are the site's own.
 */
export const EPIC_FACTS: Readonly<Record<ClassName, EpicFacts>> = {
  Bard: { weapons: ['Singing Short Sword'], guideUrl: 'https://www.eqprogression.com/bard-1-0-epic-quest/' },
  Beastlord: { weapons: ['Claw of the Savage Spirit'], guideUrl: 'https://www.eqprogression.com/beastlord-1-0-epic-quest/' },
  Berserker: { weapons: ['Kerasian Axe of Ire'], guideUrl: 'https://www.eqprogression.com/berserker-1-0-epic-guide/' },
  Cleric: { weapons: ['Water Sprinkler of Nem Ankh'], guideUrl: 'https://www.eqprogression.com/cleric-epic-1-0/' },
  Druid: { weapons: ['Nature Walkers Scimitar'], guideUrl: 'https://www.eqprogression.com/druid-1-0-epic-quest/' },
  Enchanter: { weapons: ['Staff of the Serpent'], guideUrl: 'https://www.eqprogression.com/enchanter-1-0-epic-quest/' },
  Magician: { weapons: ['Orb of Mastery'], guideUrl: 'https://www.eqprogression.com/magician-1-0-epic-quest/' },
  Monk: { weapons: ['Celestial Fists'], guideUrl: 'https://www.eqprogression.com/monk-1-0-epic-quest/' },
  Necromancer: { weapons: ['Scythe of the Shadowed Soul'], guideUrl: 'https://www.eqprogression.com/necromancer-1-0-epic-quest/' },
  Paladin: { weapons: ['Fiery Defender'], guideUrl: 'https://www.eqprogression.com/paladin-1-0-epic-quest/' },
  Ranger: { weapons: ['Swiftwind', 'Earthcaller'], guideUrl: 'https://www.eqprogression.com/ranger-1-0-epic-quest/' },
  Rogue: { weapons: ['Ragebringer'], guideUrl: 'https://www.eqprogression.com/rogue-1-0-epic-quest/' },
  'Shadow Knight': { weapons: ["Innoruuk's Curse"], guideUrl: 'https://www.eqprogression.com/shadow-knight-1-0-epic-quest/' },
  Shaman: { weapons: ['Spear of Fate'], guideUrl: 'https://www.eqprogression.com/shaman-1-0-epic-quest/' },
  Warrior: { weapons: ['Jagged Blade of War'], guideUrl: 'https://www.eqprogression.com/warrior-1-0-epic-quest/' },
  Wizard: { weapons: ['Staff of the Four'], guideUrl: 'https://www.eqprogression.com/wizard-1-0-epic-quest/' }
}

/** "Shadow Knight Epic Quest" -> Shadow Knight; anything else -> null. */
export function epicClassOf(page: string): ClassName | null {
  const m = /^(.+?)\s+epic quest$/i.exec(page.trim())
  return m ? canonicalClass(m[1]) : null
}

/** Each class's epic quest page in the catalog. A class the wiki has no page for is absent. */
export function epicQuestsByClass(catalog: readonly QuestEntry[]): Map<ClassName, QuestEntry> {
  const out = new Map<ClassName, QuestEntry>()
  for (const q of catalog) {
    const cls = epicClassOf(q.page)
    if (cls !== null && !out.has(cls)) out.set(cls, q)
  }
  return out
}

/** A stored class pick, or null for anything that is not one of the 16 names. */
export function sanitizeEpicClass(raw: unknown): ClassName | null {
  if (typeof raw !== 'string') return null
  return (CLASS_NAMES as readonly string[]).includes(raw) ? (raw as ClassName) : null
}

/**
 * The class the tab opens on: the one picked this session, else the character's first resolved
 * class, else the first class in the list.
 */
export function defaultEpicClass(picked: ClassName | null, myClasses: readonly string[]): ClassName {
  if (picked !== null) return picked
  for (const c of myClasses) {
    const cls = canonicalClass(c)
    if (cls !== null) return cls
  }
  return CLASS_NAMES[0]
}

/** The character's own classes, canonical, in loadout order, no repeats. */
export function myEpicClasses(myClasses: readonly string[]): ClassName[] {
  const out: ClassName[] = []
  for (const c of myClasses) {
    const cls = canonicalClass(c)
    if (cls !== null && !out.includes(cls)) out.push(cls)
  }
  return out
}

export interface EpicReward {
  /** the epic weapon(s) */
  weapons: readonly string[]
  /** every other reward the wiki lists along the way (intermediate pieces, armor) */
  alongTheWay: string[]
}

/** The weapon and the rest of the rewards, without listing the weapon twice. */
export function epicReward(cls: ClassName, quest: QuestEntry | null): EpicReward {
  const weapons = EPIC_FACTS[cls].weapons
  const weaponKeys = new Set(weapons.map(questItemKey))
  const alongTheWay: string[] = []
  for (const r of quest?.rewards ?? []) {
    const key = questItemKey(r.name)
    if (key === '' || weaponKeys.has(key) || alongTheWay.some((n) => questItemKey(n) === key)) continue
    alongTheWay.push(r.name)
  }
  return { weapons, alongTheWay }
}

export interface KeyPiece {
  name: string
  /** this character has looted it */
  held: boolean
}

/** The quest's required items, each marked held when the loot history has it. */
export function epicKeyPieces(quest: QuestEntry | null, heldKeys: ReadonlySet<string>): KeyPiece[] {
  const out: KeyPiece[] = []
  const seen = new Set<string>()
  for (const name of quest?.requiredItems ?? []) {
    const key = questItemKey(name)
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    out.push({ name, held: heldKeys.has(key) })
  }
  return out
}

/** How many of the key pieces the loot history has. */
export function keyPiecesHeld(pieces: readonly KeyPiece[]): number {
  let n = 0
  for (const p of pieces) if (p.held) n += 1
  return n
}

/** "12 of 39 steps", and the bar's percentage. A quest with no walkthrough reads 0 of 0 at 0%. */
export function epicStepSummary(done: number, total: number): { text: string; percent: number } {
  const d = Math.max(0, Math.min(done, total))
  const percent = total > 0 ? Math.round((d / total) * 100) : 0
  return { text: `${String(d)} of ${String(total)} steps`, percent }
}

// questLink — ONE SEAM FOR EVERY "USED IN QUEST" NAME (owner, 2026-12-01: "quest lines should be
// clickable to take you to the appropriate quest").
//
// The spellLink.tsx pattern, for quests: the app publishes its two quest openers (the Quests tab
// on a catalog page, and the Sky tracker on one of its quests) through a context, and every quest
// name drawn for an item asks `useQuestUseOpener(use)` whether it can go anywhere. Where to go is
// decided by `shared/questUseLink.ts` over the two bundled catalogs; a use that matches neither,
// or a surface with no app around it (the overlay bundle, a test), gets null and stays plain text.

import { createContext, useContext, useMemo, type JSX, type ReactNode } from 'react'
import type { ItemQuestUse, PoskyData } from '@shared/types'
import { buildQuestLinkIndex, questUseTarget, type QuestLinkIndex } from '@shared/questUseLink'
import questsJson from '../data/eqlegends/quests.json'
import { getPoskyData } from '../data'
import type { AppRouting } from '../appRouting'
import { SpellLinkProvider } from './spellLink'

export interface QuestOpeners {
  /** the Quests tab, opened on a catalog page title (`AppRouting.openQuestPage`) */
  openQuestPage: (page: string) => void
  /** the Sky tracker, anchored at a `Class::Name` quest key (`AppRouting.openQuest`) */
  openSkyQuest: (key: string) => void
}

const QuestLinkContext = createContext<QuestOpeners | null>(null)

/** Publish the app's quest openers to every quest name below. Mounted once, beside SpellLinkProvider. */
export function QuestLinkProvider({
  openQuestPage,
  openSkyQuest,
  children
}: QuestOpeners & { children: ReactNode }): JSX.Element {
  const value = useMemo(() => ({ openQuestPage, openSkyQuest }), [openQuestPage, openSkyQuest])
  return <QuestLinkContext.Provider value={value}>{children}</QuestLinkContext.Provider>
}

/**
 * THE MAIN WINDOW'S LINK PROVIDERS, in one element: every spell name (SpellLinkProvider) and every
 * quest name (QuestLinkProvider) below it becomes a link through the router's openers. One element
 * because App.tsx sits at its measured line ceiling; the two contexts stay separate.
 */
export function AppLinkProvider({
  routing,
  children
}: {
  routing: Pick<AppRouting, 'openSpell' | 'openQuestPage' | 'openQuest'>
  children: ReactNode
}): JSX.Element {
  return (
    <SpellLinkProvider open={routing.openSpell}>
      <QuestLinkProvider openQuestPage={routing.openQuestPage} openSkyQuest={routing.openQuest}>
        {children}
      </QuestLinkProvider>
    </SpellLinkProvider>
  )
}

/** Built on first use, per Sky dataset identity (getPoskyData memoizes per profile). */
let INDEX: { posky: PoskyData; idx: QuestLinkIndex } | null = null
function linkIndex(): QuestLinkIndex {
  const posky = getPoskyData()
  if (INDEX?.posky !== posky) INDEX = { posky, idx: buildQuestLinkIndex(questsJson, posky) }
  return INDEX.idx
}

/**
 * The click handler for one quest use, or null when it opens nothing: no app published openers,
 * or the quest has no page in this app. A null caller must render plain text, never a dead link.
 */
export function useQuestUseOpener(u: ItemQuestUse): (() => void) | null {
  const openers = useContext(QuestLinkContext)
  return useMemo(() => {
    if (openers === null) return null
    const target = questUseTarget(u, linkIndex())
    if (target === null) return null
    return target.kind === 'quests'
      ? () => openers.openQuestPage(target.page)
      : () => openers.openSkyQuest(target.key)
  }, [openers, u])
}

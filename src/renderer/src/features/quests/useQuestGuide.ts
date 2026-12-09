// useQuestGuide.ts — the quest page's "what next, and where" model (quest guide wave, 2026-12-09):
// the next unticked step and what it needs, every step's needs (for its "Where" row), the required
// items still needed by zone, the zones the map can open with this quest pinned, and the zone the
// log last put the character in (for "Route from <here>").
//
// The answers are shared/questGuide.ts's (pure, node-tested); this hook only gathers the inputs the
// Quests and Epics tabs both already hold: the resolved places, the loot history, the tracker's
// hand ticks and the log's proofs.

import { useMemo } from 'react'
import type { CharacterSnap, QuestEntry } from '@shared/types'
import { questItemKey } from '../../../../shared/questIndex'
import type { QuestLocations } from '../../../../shared/questLocations'
import type { QuestProgress } from '../../../../shared/questProgress'
import {
  beyondChips,
  nextStepIndex,
  questMapZones,
  stepNeeds,
  stepZoneOrTrail,
  stillNeeded,
  type NamedZone,
  type QuestMapZone,
  type StepNeeds,
  type StillNeeded
} from '../../../../shared/questGuide'
import { zoneName as travelZoneName } from '../../../../shared/travel/graph'
import { zoneShortNameFromCatalog } from '../../../../shared/zones'
import { useModule } from '../../lib/useModule'
import { questLocationsFor, questMobIndex } from './questLocIndex'
import { useQuestItems } from './useQuestItems'

export interface QuestGuide {
  locs: QuestLocations
  /** index-aligned with `quest.steps` */
  needs: StepNeeds[]
  /** the first step not done, or null when all are (or there are none) */
  next: number | null
  /** where the next step happens, when anything says */
  nextZone: NamedZone | null
  still: StillNeeded
  mapZones: QuestMapZone[]
  /** the zone the log last put the character in, or null */
  here: NamedZone | null
}

/** The guide for `quest`, given the log's progress and the tracker's hand ticks. */
export function useQuestGuide(quest: QuestEntry, progress: QuestProgress | undefined, ticks: readonly number[]): QuestGuide {
  const locs = useMemo(() => questLocationsFor(quest), [quest])
  const { items } = useQuestItems()
  const heldKeys = useMemo(() => new Set(items.map((it) => it.key)), [items])
  const zoneRaw = useModule<CharacterSnap>('character')?.zone
  const here = useMemo<NamedZone | null>(() => {
    const stem = zoneShortNameFromCatalog(zoneRaw)
    return stem === null ? null : { zone: stem, name: travelZoneName(stem) }
  }, [zoneRaw])
  const base = useMemo(() => {
    const held = (name: string): boolean => heldKeys.has(questItemKey(name))
    const ctx = { quest, locs, lookup: questMobIndex(), held }
    // An NPC the step's own chips already show is not repeated under it.
    const needs = (quest.steps ?? []).map((_, i) => beyondChips(stepNeeds(ctx, i), locs.steps[i] ?? []))
    return { needs, still: stillNeeded(quest, locs, held), mapZones: questMapZones(quest, locs) }
  }, [quest, locs, heldKeys])
  const next = useMemo(() => {
    const hand = new Set(ticks)
    return nextStepIndex(quest.steps?.length ?? 0, (i) => (progress?.auto.has(i) ?? false) || hand.has(i))
  }, [quest.steps, progress, ticks])
  const nextZone = useMemo(() => (next === null ? null : stepZoneOrTrail(quest, next, locs, base.needs)), [quest, next, locs, base.needs])
  return { locs, ...base, next, nextZone, here }
}

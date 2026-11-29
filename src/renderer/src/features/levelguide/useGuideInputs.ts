// useGuideInputs — the Level Guide's four inputs, each defaulting to what the log says about the
// character and each changeable by the player.
//
//   * LEVEL follows the STATED level (useStatedLevel: the later of your last ding and your own
//     `/who` row), the same number the Leveling tab's hero shows. A typed level overrides it.
//   * TRIO follows the combo module's CURRENT interval, the loadout progressionStats' combo seam is
//     built from. Only a slot the module RESOLVED (one candidate) is taken; an ambiguous or unknown
//     slot arrives as "Unknown", never as a guessed class.
//   * GEAR and SOLO/GROUP are plain choices.
//
// The overrides live in renderer storage (gear/areaMemory.ts tiers) because a view unmounts on
// every tab switch; `null` in an override means "follow the character", which is what Reset sets.

import { useCallback, useMemo } from 'react'
import type { ProgressionSnap } from '@shared/types'
import type { ComboInterval } from '@shared/classCombo'
import type { TrioSlot } from '@shared/levelingGuide/roles'
import {
  EMPTY_GUIDE_OVERRIDE,
  sanitizeGuideOverride,
  sanitizeGuidePrefs,
  threeSlots,
  type GuideOverride,
  type GuidePrefs
} from '@shared/levelingGuide/form'
import { useModule } from '../../lib/useModule'
import { useRemembered } from '../gear/useAreaMemory'
import { EMPTY_PROGRESSION } from '../leveling/progressionDelta'
import { useStatedLevel, type StatedLevel } from '../leveling/useStatedLevel'
import { useComboSnap } from '../profiles/ClassComboData'

export interface GuideInputs {
  prog: ProgressionSnap
  intervals: ComboInterval[]
  stated: StatedLevel
  /** the trio the log points at, three slots, unknowns as null */
  detectedTrio: TrioSlot[]
  level: number
  trio: TrioSlot[]
  prefs: GuidePrefs
  setPrefs: (next: GuidePrefs) => void
  override: GuideOverride
  setLevel: (level: number | null) => void
  setTrio: (trio: TrioSlot[] | null) => void
  reset: () => void
}

/** A slot the module resolved to one class, or null. */
function resolvedOrNull(interval: ComboInterval | null): TrioSlot[] {
  return threeSlots(interval?.slots.map((s) => (s.candidates.length === 1 ? s.candidates[0] : null)) ?? [])
}

export function useGuideInputs(): GuideInputs {
  const prog = useModule<ProgressionSnap>('progression') ?? EMPTY_PROGRESSION
  const stated = useStatedLevel(prog)
  const combo = useComboSnap()
  const detectedTrio = useMemo(() => resolvedOrNull(combo.current), [combo])
  const [prefs, setPrefs] = useRemembered('eq.levelguide.prefs', sanitizeGuidePrefs)
  const [override, setOverride] = useRemembered('eq.levelguide.override', sanitizeGuideOverride)
  const setLevel = useCallback((level: number | null) => setOverride({ ...override, level }), [override, setOverride])
  const setTrio = useCallback((trio: TrioSlot[] | null) => setOverride({ ...override, trio }), [override, setOverride])
  const reset = useCallback(() => setOverride(EMPTY_GUIDE_OVERRIDE), [setOverride])
  return {
    prog,
    intervals: combo.intervals,
    stated,
    detectedTrio,
    level: override.level ?? stated.level ?? 1,
    trio: override.trio ?? detectedTrio,
    prefs,
    setPrefs,
    override,
    setLevel,
    setTrio,
    reset
  }
}

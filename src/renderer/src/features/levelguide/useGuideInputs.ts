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
// The override is stamped with the character's log path and read through `overrideFor`, so a
// character switch inside one session drops it rather than carrying one character's picks over.

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ProgressionSnap } from '@shared/types'
import type { ComboInterval } from '@shared/classCombo'
import type { TrioSlot } from '@shared/levelingGuide/roles'
import {
  EMPTY_GUIDE_OVERRIDE,
  NO_CHARACTER_KEY,
  clampLevel,
  overrideFor,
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

/** The active character's log path, the key an override is written under. */
function useOwnerKey(): string {
  const [owner, setOwner] = useState<string>(NO_CHARACTER_KEY)
  useEffect(() => {
    let live = true
    window.eq.getCharacter().then(
      (c) => {
        if (live) setOwner(c?.logPath ?? NO_CHARACTER_KEY)
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])
  return owner
}

export function useGuideInputs(): GuideInputs {
  const prog = useModule<ProgressionSnap>('progression') ?? EMPTY_PROGRESSION
  const stated = useStatedLevel(prog)
  const combo = useComboSnap()
  const detectedTrio = useMemo(() => resolvedOrNull(combo.current), [combo])
  const owner = useOwnerKey()
  const [prefs, setPrefs] = useRemembered('eq.levelguide.prefs', sanitizeGuidePrefs)
  const [stored, setStored] = useRemembered('eq.levelguide.override', sanitizeGuideOverride)
  // Another character's override reads as none: it describes a different level and trio.
  const override = overrideFor(stored, owner)
  const setLevel = useCallback(
    (level: number | null) => setStored({ ...override, logPath: owner, level }),
    [override, owner, setStored]
  )
  const setTrio = useCallback(
    (trio: TrioSlot[] | null) => setStored({ ...override, logPath: owner, trio }),
    [override, owner, setStored]
  )
  const reset = useCallback(() => setStored(EMPTY_GUIDE_OVERRIDE), [setStored])
  return {
    prog,
    intervals: combo.intervals,
    stated,
    detectedTrio,
    // The stated level is clamped too: the ranking and the pace band both assume 1-55 (the cap).
    level: override.level ?? clampLevel(stated.level) ?? 1,
    trio: override.trio ?? detectedTrio,
    prefs,
    setPrefs,
    override,
    setLevel,
    setTrio,
    reset
  }
}

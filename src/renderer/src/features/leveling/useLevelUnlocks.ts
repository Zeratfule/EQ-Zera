// useLevelUnlocks — the renderer's ONE pull of the level-unlock dataset, and the combo join
// every reader of it performs (docs/plans/levelup-whats-new.md).
//
// WHY A MODULE-LEVEL CACHE. The dataset is built in main mostly from two COMPILE-TIME JSONs
// (spells.json + classes.json). One in-flight promise, shared by every caller, means the panel and
// the always-mounted ding detector cost exactly one IPC between them however many times either
// remounts.
//
// AND WHY IT IS RE-PULLED ANYWAY (2026-12-03). Since the Kunark ruling the dataset also carries the
// disciplines read off the player's own spell file, and main withholds those until Kunark's launch
// day: an app left open over midnight into Dec 8 has to see them appear, and so does one whose
// spell file is first read (or patched) while it runs. So the shared pull is dropped when the local
// DAY changes, and a mounted panel asks again every REFRESH_MS; main answers from its own cache
// unless something moved, and the panel only re-renders when the answer did.
//
// A FAILED PULL IS EMPTY, NEVER A THROW. The panel then renders its "no unlock data" state and
// the toast falls back to celebrating the level alone — the same shapes a class with zero
// unlocks at that level produces, so there is no second failure path to reason about.

import { useEffect, useMemo, useState } from 'react'
import { EMPTY_UNLOCK_DATA, comboClassesOf, type ComboClasses, type LevelUnlockData } from '@shared/levelUnlocks'
import { localDay } from '@shared/kunarkLaunch'
import { useComboSnap } from '../profiles/ClassComboData'

/** How often a mounted panel asks main whether the dataset moved. */
const REFRESH_MS = 10 * 60_000

let pending: Promise<LevelUnlockData> | null = null
let pendingDay = ''

/** The clock the day boundary is read on: the e2e harness's pinned one, else the real one. */
function today(): string {
  return localDay(window.eq.e2eNowMs ?? Date.now())
}

/** The shared pull. Exported for the detector, which needs the data outside React's render. */
export function levelUnlocks(): Promise<LevelUnlockData> {
  const day = today()
  if (day !== pendingDay) pending = null
  pendingDay = day
  pending ??= window.eq.getLevelUnlocks().catch(() => EMPTY_UNLOCK_DATA)
  return pending
}

/**
 * What would make a re-pulled dataset worth a re-render. The client rows arrive or leave as whole
 * spell rows, so the row count moves exactly when they do; main owns everything else about them.
 */
function signature(d: LevelUnlockData): string {
  return String(d.spells.length)
}

/** The dataset, or the empty one until it lands. Never null — an unloaded panel shows empty lists. */
export function useLevelUnlocks(): LevelUnlockData {
  const [data, setData] = useState<LevelUnlockData>(EMPTY_UNLOCK_DATA)
  useEffect(() => {
    let live = true
    let seen = ''
    const take = (d: LevelUnlockData): void => {
      if (!live || signature(d) === seen) return
      seen = signature(d)
      setData(d)
    }
    void levelUnlocks().then(take)
    const timer = setInterval(() => {
      // A fresh pull, not the shared promise: main is the one that knows whether anything moved.
      pending = null
      void levelUnlocks().then(take)
    }, REFRESH_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  return data
}

/**
 * The loadout the character is running NOW — the panel's chips ("which of these are mine").
 *
 * The CURRENT interval, not a `Date.now()` join: they answer the same question, and the module's
 * own `current` cannot drift a frame behind the clock. The toast takes the other form
 * (`comboClassesAt(intervals, ding.ts)`, law 10) because a ding is a timestamped record.
 */
export function useCurrentComboClasses(): ComboClasses {
  const snap = useComboSnap()
  return useMemo(() => comboClassesOf(snap.current), [snap])
}

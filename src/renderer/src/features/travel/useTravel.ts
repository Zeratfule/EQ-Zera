// useTravel - the Travel tab's state: the two picks, the options, and the route they produce.
//
// The picks and options live in the gear area's remembered-field mechanism (a view unmounts on
// every tab switch). An unset From follows the zone the log last put the character in, so the tab
// opens on "from where I am" without writing that guess into storage.

import { useCallback, useMemo } from 'react'
import type { CharacterSnap } from '@shared/types'
import {
  HERE,
  resolvePick,
  sanitizeTravelOptions,
  sanitizeTravelRoute,
  swapPicks,
  type TravelOptions,
  type TravelRoutePick
} from '../../../../shared/travel/options'
import { planRoute, type RouteResult } from '../../../../shared/travel/route'
import { routeSteps, type RouteStep } from '../../../../shared/travel/steps'
import { zoneLevelBands, zonePicks, type LevelBand, type ZonePick } from '../../../../shared/travel/zonePicks'
import { zoneShortNameFromCatalog } from '../../../../shared/zones'
import { useModule } from '../../lib/useModule'
import { useRemembered } from '../gear/useAreaMemory'
import { MOB_CATALOG } from '../mobs/mobSearch'

let BANDS: Map<string, LevelBand> | null = null

/** The mob catalog's level range per zone, built once per app run. */
export function levelBands(): Map<string, LevelBand> {
  BANDS ??= zoneLevelBands(MOB_CATALOG)
  return BANDS
}

export interface TravelState {
  picks: ZonePick[]
  from: string | null
  to: string | null
  /** True when From is following the log rather than a pick. */
  fromIsHere: boolean
  /** True when To is following the log (after a swap). */
  toIsHere: boolean
  /** The zone the log last put the character in, or null. */
  here: string | null
  /** The clock the tab reads Kunark's launch day at, fixed when the tab mounts. */
  nowMs: number
  /** Point From back at the log's zone. */
  followHere: () => void
  options: TravelOptions
  result: RouteResult | null
  steps: RouteStep[]
  setFrom: (z: string | null) => void
  setTo: (z: string | null) => void
  swap: () => void
  setOptions: (o: TravelOptions) => void
}

export function useTravel(): TravelState {
  const [route, setRoute] = useRemembered<TravelRoutePick>('eq.travel.route', sanitizeTravelRoute)
  const [options, setOptions] = useRemembered<TravelOptions>('eq.travel.options', sanitizeTravelOptions)
  const zone = useModule<CharacterSnap>('character')?.zone
  const here = useMemo(() => zoneShortNameFromCatalog(zone), [zone])
  const from = resolvePick(route.from, here, true)
  const to = resolvePick(route.to, here, false)
  // one clock per mount: a tab switch remounts the view, so launch day is picked up on the next
  // visit. The e2e harness may pin it (EQ_E2E_NOW, read only under EQ_E2E=1).
  const nowMs = useMemo(() => window.eq.e2eNowMs ?? Date.now(), [])
  const picks = useMemo(() => zonePicks(nowMs), [nowMs])
  const result = useMemo(() => (from !== null && to !== null ? planRoute(from, to, options, nowMs) : null), [from, to, options, nowMs])
  const steps = useMemo(() => (result ? routeSteps(result) : []), [result])
  const setFrom = useCallback((z: string | null) => setRoute({ ...route, from: z }), [route, setRoute])
  const setTo = useCallback((z: string | null) => setRoute({ ...route, to: z }), [route, setRoute])
  // swaps the STORED picks, so a "follow where I am" pick moves sides without pinning today's zone
  const swap = useCallback(() => setRoute(swapPicks(route)), [route, setRoute])
  const followHere = useCallback(() => setRoute({ ...route, from: null }), [route, setRoute])
  const isHere = (p: string | null, isFrom: boolean): boolean => here !== null && (p === HERE || (isFrom && p === null))
  return {
    picks,
    from,
    to,
    fromIsHere: isHere(route.from, true),
    toIsHere: isHere(route.to, false),
    here,
    nowMs,
    options,
    result,
    steps,
    setFrom,
    setTo,
    swap,
    followHere,
    setOptions
  }
}

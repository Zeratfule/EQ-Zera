// travel/steps.ts - a route as the turn-by-turn list the Travel tab draws. Render-ready: the
// renderer maps these rows to elements and derives nothing.
//
// LOCATIONS ARE IN /loc ORDER: north-south first, then east-west (the game prints Y, X, Z).
// `LOC_ORDER_NOTE` says so on screen.

import type { ZoneShort } from '../maps'
import { zoneName, type Edge } from './graph'
import type { RouteLeg, RouteResult } from './route'
import type { Confidence, Pt, TravelSource } from './types'

export const LOC_ORDER_NOTE = 'Locations are in /loc order: north-south first, then east-west (Y, X).'
export const ESTIMATE_NOTE = 'All times are estimates: a straight-line run at normal speed plus a short wait at each zone line.'

/** A location as the step shows it and the map viewer takes it. */
export interface StepLoc {
  ns: number
  ew: number
  z?: number
}

export interface RouteStep {
  n: number
  zone: ZoneShort
  zoneName: string
  to: ZoneShort
  toName: string
  /** The instruction, one sentence. */
  text: string
  /** Where to go, when known: the step's map pin. */
  loc: StepLoc | null
  /** Extra plain-language lines: the cost, a requirement, a caveat. */
  notes: string[]
  sec: number
  /** Show sources and confidence (NPC ports and EQ Legends connections; database lines stay quiet). */
  cited: boolean
  sources: readonly TravelSource[]
  confidence: Confidence | null
  /** The way runs through a dungeon: the view warns with the zone's mob levels. */
  dungeon: boolean
}

/** `(12, -340)` - /loc order, whole numbers. A line that spans an axis shows only the pinned one. */
export function locText(p: Pt | null): string | null {
  if (!p) return null
  const [ns, ew] = p
  if (ns !== null && ew !== null) return `(${String(ns)}, ${String(ew)})`
  if (ns !== null) return `(${String(ns)}, any)`
  if (ew !== null) return `(any, ${String(ew)})`
  return null
}

function stepLoc(p: Pt | null): StepLoc | null {
  if (p?.[0] === null || p?.[1] === null || !p) return null
  return p[2] === null ? { ns: p[0], ew: p[1] } : { ns: p[0], ew: p[1], z: p[2] }
}

function at(e: Edge): string {
  const loc = locText(e.exit)
  return loc === null ? '' : ` at loc ${loc}`
}

function actionText(e: Edge): string {
  const to = zoneName(e.to)
  switch (e.kind) {
    case 'zoneline':
      return e.exit ? `Run to the zone line to ${to}${at(e)}.` : `Run to the zone line to ${to} (no location on file).`
    case 'door':
      return `Click through to ${to}${at(e)}.`
    case 'boat':
      return `Take the boat to ${to} from the dock${at(e)}.`
    case 'npcport':
      return e.say !== undefined
        ? `Talk to ${e.npc ?? 'the translocator'}${at(e)} and say "${e.say}".`
        : `Talk to ${e.npc ?? 'the translocator'}${at(e)} and ask to go to ${to}.`
    case 'gate':
      return `Cast Gate to return to your bind point in ${to}.`
    case 'origin':
      return `Use Origin to go home to ${to}.`
    case 'selfport':
      return `Cast your own port to ${to}.`
  }
}

function minutes(sec: number): string {
  return `${String(Math.round(sec / 60))} min`
}

function notesFor(leg: RouteLeg, last: boolean): string[] {
  const e = leg.edge
  const out: string[] = []
  if (e.note !== undefined) out.push(e.note)
  if (e.waitSec > 0) out.push(`Average wait for the boat: about ${minutes(e.waitSec)}.`)
  if (e.requires !== undefined) out.push(`Needs ${e.requires}.`)
  if (e.kind === 'origin') out.push('Origin can be used once every 18 minutes.')
  // the next leg was measured from an assumed landing spot: say so only when there IS a next leg
  if (e.landingNote !== undefined && !last) out.push(e.landingNote)
  if (leg.runGuessed && !e.anywhere) out.push('No coordinates on file for this crossing, so its time is a rough guess.')
  return out
}

export function routeSteps(result: RouteResult): RouteStep[] {
  if (!result.ok) return []
  return result.legs.map((leg, i) => {
    const e = leg.edge
    const cited = e.origin !== 'peq' || e.confidence !== undefined
    return {
      n: i + 1,
      zone: leg.zone,
      zoneName: zoneName(leg.zone),
      to: e.to,
      toName: zoneName(e.to),
      text: e.action ?? actionText(e),
      loc: stepLoc(e.mark ?? e.exit),
      dungeon: e.dungeon === true,
      notes: notesFor(leg, i === result.legs.length - 1),
      sec: leg.sec,
      cited,
      sources: cited ? e.sources : [],
      confidence: cited ? (e.confidence ?? null) : null
    }
  })
}

/** `12 min`, `1 h 5 min`, `40 s` - an estimate's duration. */
export function durationText(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  if (s < 60) return `${String(s)} s`
  const m = Math.round(s / 60)
  return m < 60 ? `${String(m)} min` : `${String(Math.floor(m / 60))} h ${String(m % 60)} min`
}

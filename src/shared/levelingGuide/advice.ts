// levelingGuide/advice.ts — the community advice the guide repeats in plain words: which
// difficulty tier a gear level suggests, which trio shapes the sources write about, and the
// Kunark note. Every string here is advice, and the UI says so.

import type { GearTier, PlayMode } from './types'
import { hasRole, type RoleCoverage } from './roles'
import { KUNARK_DATE, kunarkIsOut } from '../kunarkLaunch'

export interface GearChoice {
  id: GearTier
  label: string
  /** the difficulty tiers this gear suggests, D0..D4 */
  lo: number
  hi: number
}

/**
 * GEAR -> DIFFICULTY. No official guidance exists; this is what the sources converge on: stay at
 * D0-D2 on a first run, move to D3-D4 once planar gear is in.
 */
export const GEAR_TIERS: readonly GearChoice[] = [
  { id: 'fresh', label: 'Fresh / quest gear', lo: 0, hi: 1 },
  { id: 'dungeon', label: 'Dungeon gear', lo: 1, hi: 2 },
  { id: 'planar', label: 'Planar gear', lo: 3, hi: 4 }
]

export const GEAR_DEFAULT: GearTier = 'fresh'

export function gearChoice(id: GearTier): GearChoice {
  return GEAR_TIERS.find((g) => g.id === id) ?? GEAR_TIERS[0]
}

/** `D0-D1`. */
export function tierText(g: GearChoice): string {
  return `D${String(g.lo)}-D${String(g.hi)}`
}

/** The sentence under the gear selector. It says plainly that this is advice. */
export const GEAR_ADVICE =
  'Community advice, not official: mob HP rises about 10-15% per tier, so go up a tier only if your kill speed holds.'

/** A trio shape the sources write about, and the camps they name for it. */
export interface TrioArchetype {
  id: string
  label: string
  /** spot ids the sources name for this shape */
  picks: readonly string[]
  note: string
  matches: (cov: RoleCoverage, mode: PlayMode) => boolean
}

const has = hasRole

/** Checked in order; the first match names the trio. */
export const TRIO_ARCHETYPES: readonly TrioArchetype[] = [
  {
    id: 'grouped',
    label: 'Grouped',
    picks: ['lowerguk', 'sola', 'kedge', 'hole'],
    note: 'The group bonus is small and XP is split, so groups shine on named and loot more than raw speed.',
    matches: (_cov, mode) => mode === 'group'
  },
  {
    id: 'petHealer',
    label: 'Pet + healer',
    picks: ['befallen', 'najena', 'unrest', 'splitpaw', 'hole', 'hate'],
    note: 'Self-sufficient: the pet tanks and the healer keeps it up. Pets now reach your level.',
    matches: (cov) => cov.roles.pet === 'full' && cov.roles.healer === 'full'
  },
  {
    id: 'charmCc',
    label: 'Charm / CC',
    picks: ['upperguk', 'lowerguk', 'hate', 'fear'],
    note: 'CC opens the camps that need it, and charm and mez caps rise with spell tier.',
    matches: (cov) => cov.roles.cc === 'full'
  },
  {
    id: 'tankHealer',
    label: 'Tank + healer',
    picks: ['lowerguk', 'sola', 'kedge', 'solb'],
    note: 'Handles dense pulls and the Guk maze. Bring snare or root for runners.',
    matches: (cov) => has(cov, 'tank') && !cov.petTankOnly && cov.roles.healer === 'full'
  },
  {
    id: 'fearKite',
    label: 'Fear-kite caster',
    picks: ['najena'],
    note: 'Kiting works outdoors and in Najena; dense indoor crawls punish it.',
    matches: (cov) => cov.classes.includes('NEC') && !has(cov, 'healer')
  },
  {
    id: 'pureMelee',
    label: 'Melee, no healer',
    picks: ['befallen', 'crushbone', 'blackburrow'],
    note: 'Stay at D0-D1, avoid the Lower Guk dead side, and skip solo Plane of Fear.',
    matches: (cov) => cov.melee && !has(cov, 'healer') && cov.roles.pet !== 'full'
  }
]

/** The archetype the trio reads as, or null when none of them fits. */
export function trioArchetype(cov: RoleCoverage, mode: PlayMode): TrioArchetype | null {
  return TRIO_ARCHETYPES.find((a) => a.matches(cov, mode)) ?? null
}

/** Rulers of Kunark lands on this date (shared/kunarkLaunch.ts), and the guide says what it will change. */
export { KUNARK_DATE }

const KUNARK_BEFORE =
  'Rulers of Kunark arrives December 8, 2026. Expect levels 35-50 to change: new zones open, and the ' +
  'Reincarnation Token crawls move to Kunark dungeons. This guide has no Kunark data yet.'
const KUNARK_AFTER =
  'Rulers of Kunark is out, so the 35-50 picks here may be out of date: they were checked before ' +
  'the Kunark zones opened. This guide has no Kunark data yet, so it has no picks for levels 51-55.'

/** The Kunark note for the day `nowMs` falls on. The clock is passed in so the switch is testable. */
export function kunarkNote(nowMs: number): string {
  return kunarkIsOut(nowMs) ? KUNARK_AFTER : KUNARK_BEFORE
}

/** The Kunark note is shown for levels it will change, with a little lead-in. */
export function kunarkApplies(level: number): boolean {
  return level >= 30
}

// levelingGuide/form.ts — what the guide's inputs remember, and the readers that make a stored
// value degrade instead of error (the areaMemory rule). Two halves, two lifetimes:
//
//   * PREFS (restart tier): the gear level and solo/group. A shape the player chose on purpose.
//   * OVERRIDE (session tier): a typed level or a changed trio. Both describe the character on
//     screen, so they must not greet a later launch, possibly on another character. `null` means
//     "follow the character", which is the default and what Reset returns to.

import { MAX_COMBO_SLOTS, isClassAbbr } from '../classCombo'
import type { TrioSlot } from './roles'
import type { GearTier, PlayMode } from './types'
import { GEAR_DEFAULT, GEAR_TIERS } from './advice'
import { MAX_LEVEL } from './pace'

export interface GuidePrefs {
  gear: GearTier
  mode: PlayMode
}

export const DEFAULT_GUIDE_PREFS: GuidePrefs = { gear: GEAR_DEFAULT, mode: 'solo' }

export interface GuideOverride {
  /** a level the player typed, or null to follow the character */
  level: number | null
  /** three slots the player picked, or null to follow the detected loadout */
  trio: TrioSlot[] | null
}

export const EMPTY_GUIDE_OVERRIDE: GuideOverride = { level: null, trio: null }

function asRecord(raw: unknown): Record<string, unknown> | null {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
}

export function sanitizeGuidePrefs(raw: unknown): GuidePrefs {
  const o = asRecord(raw)
  if (o === null) return DEFAULT_GUIDE_PREFS
  const gear = GEAR_TIERS.find((g) => g.id === o.gear)?.id ?? DEFAULT_GUIDE_PREFS.gear
  const mode: PlayMode = o.mode === 'group' || o.mode === 'solo' ? o.mode : DEFAULT_GUIDE_PREFS.mode
  return { gear, mode }
}

/** A level 1-50, or null. */
export function clampLevel(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  return Math.min(MAX_LEVEL, Math.max(1, Math.round(raw)))
}

/** Exactly three slots, each a class code or null; anything else is "follow the loadout". */
export function sanitizeTrio(raw: unknown): TrioSlot[] | null {
  if (!Array.isArray(raw) || raw.length !== MAX_COMBO_SLOTS) return null
  return (raw as unknown[]).map((v) => (isClassAbbr(v) ? v : null))
}

export function sanitizeGuideOverride(raw: unknown): GuideOverride {
  const o = asRecord(raw)
  if (o === null) return EMPTY_GUIDE_OVERRIDE
  return { level: clampLevel(o.level), trio: sanitizeTrio(o.trio) }
}

/** Pad or cut a detected trio to exactly three slots. */
export function threeSlots(slots: readonly TrioSlot[]): TrioSlot[] {
  const out = slots.slice(0, MAX_COMBO_SLOTS)
  while (out.length < MAX_COMBO_SLOTS) out.push(null)
  return out
}

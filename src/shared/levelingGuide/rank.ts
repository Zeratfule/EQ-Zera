// levelingGuide/rank.ts — THE RANKING: (level, trio, gear, solo/group) -> ordered spots.
//
// PURE, and pinned by tests/levelingGuideRank.test.mts. The rules, in the order they apply:
//
//   1. CANDIDATES. A spot is a candidate when the level sits inside its band, or within
//      `NEAR_LEVELS` of either end (a "near" row, ranked after every in-band row and saying which
//      way it is off).
//   2. NOTHING IS HIDDEN FOR A MISSING ROLE. A spot whose needs the trio lacks (needsTank,
//      needsHealer, needsCC, needsWaterBreathing) stays in the list, ranks below every spot the
//      trio CAN run, and says what is missing ("Needs a healer"). Grouped, every missing need
//      becomes a "bring one" note instead, because a groupmate can fill it (water breathing too: a
//      SHM, ENC or BRD in the group can cast it). An unknown slot hedges every such warning.
//   3. SOFT DEMOTIONS. A solo player looking at a group camp (or the reverse), or fresh gear at the
//      very bottom of a band, keeps the spot in the fitting tier but behind the clean fits.
//   4. WITHIN A TIER: fewer gaps first, then CONFIDENCE (strong, moderate, thin), then higher ZEM
//      inside a confidence level (no ZEM published sorts last), then a community pick for the
//      trio's shape, then more reasons it fits, then name. Agreement leads because a high ZEM on
//      one source is a weaker claim than a camp several players independently leveled in.
//
// Gear does not change the ZEM order: it picks the difficulty tier to run (advice.ts) and flags the
// stretch in rule 3. ZEM is a per-kill multiplier the community reports, not a rate; the guide
// never turns it into an XP-per-hour figure.

import type { Confidence, GearTier, LevelingSpot, PlayMode, SpotTrait } from './types'
import { hasRole, roleCoverage, type RoleCoverage, type TrioSlot } from './roles'
import { trioArchetype, type TrioArchetype } from './advice'
import { SPOTS, confidenceOf } from './spots'
import { clampLevel } from './pace'

/** How far outside a band a spot still shows, as a "near" row. */
export const NEAR_LEVELS = 3

/** Levels at the very bottom of a band where fresh gear is flagged as a stretch. */
export const FRESH_STRETCH_LEVELS = 2

export interface GuideInput {
  level: number
  trio: readonly TrioSlot[]
  gear: GearTier
  mode: PlayMode
}

/** fits: run it as you are. warn: the trio lacks something it needs. near: just outside the band. */
export type SpotFit = 'fits' | 'warn' | 'near'

export interface RankedSpot {
  spot: LevelingSpot
  confidence: Confidence
  fit: SpotFit
  /** what the trio lacks that the camp needs - each one ranks the spot lower */
  gaps: string[]
  /** why it suits this trio */
  reasons: string[]
  /** what to watch */
  cautions: string[]
  /** true when the sources name this camp for the trio's shape */
  archetypePick: boolean
  /** the one short "why it fits / what to watch" line */
  line: string
}

export interface GuideRanking {
  coverage: RoleCoverage
  archetype: TrioArchetype | null
  spots: RankedSpot[]
}

const CONFIDENCE_ORDER: Record<Confidence, number> = { strong: 0, moderate: 1, thin: 2 }

interface Needs {
  gaps: string[]
  reasons: string[]
  cautions: string[]
}

/** The unknown-slot hedge: a missing role might be the class nobody has stated. */
function hedge(cov: RoleCoverage, text: string, tail = 'unless your unknown class is one'): string {
  return cov.unknownSlots > 0 ? `${text}, ${tail}` : text
}

/** Requirement 2: solo, a missing need is a gap; grouped, a groupmate can bring it. */
function roleNeed(
  o: { cov: RoleCoverage; mode: PlayMode; met: boolean; gap: string; bring: string; tail?: string },
  out: Needs
): void {
  if (o.met) return
  if (o.mode === 'group') out.cautions.push(o.bring)
  else out.gaps.push(hedge(o.cov, o.gap, o.tail))
}

function needsOf(spot: LevelingSpot, cov: RoleCoverage, mode: PlayMode): Needs {
  const out: Needs = { gaps: [], reasons: [], cautions: [] }
  const t = new Set(spot.traits)
  if (t.has('needsTank')) {
    const met = hasRole(cov, 'tank')
    roleNeed({ cov, mode, met, gap: 'Needs a tank', bring: 'Bring a tank in the group' }, out)
    if (met) out.reasons.push(cov.petTankOnly ? 'your pet can tank it' : 'you bring the tank')
  }
  if (t.has('needsHealer')) {
    const met = hasRole(cov, 'healer')
    roleNeed({ cov, mode, met, gap: 'Needs a healer', bring: 'Bring a healer in the group' }, out)
    if (cov.roles.healer === 'weak') out.cautions.push('your only healer is a light one')
    else if (met) out.reasons.push('you bring the healer')
  }
  if (t.has('needsCC')) {
    const met = hasRole(cov, 'cc')
    roleNeed({ cov, mode, met, gap: 'Needs CC (an enchanter or bard)', bring: 'Bring CC in the group' }, out)
    if (met) out.reasons.push('you bring the CC')
  }
  if (t.has('needsWaterBreathing')) {
    const met = hasRole(cov, 'breathing')
    roleNeed(
      {
        cov,
        mode,
        met,
        gap: 'Needs water breathing: bring an item',
        bring: 'Bring water breathing (an item, or a SHM/ENC/BRD in the group)',
        tail: 'unless one of your unknown classes can cast it'
      },
      out
    )
    if (met) out.reasons.push('you can breathe underwater')
  }
  return out
}

/** The fit hints: a trait, when it applies to the trio, and the reason or caution it adds. */
const HINTS: readonly { trait: SpotTrait; when: (cov: RoleCoverage) => boolean; reason?: string; caution?: string }[] = [
  { trait: 'petFriendly', when: (cov) => cov.roles.pet === 'full', reason: 'your pet suits it' },
  { trait: 'aeFriendly', when: (cov) => hasRole(cov, 'ae'), reason: 'AE pays off on the dense pulls' },
  { trait: 'meleeFriendly', when: (cov) => cov.melee, reason: 'good for melee' },
  { trait: 'ccFriendly', when: (cov) => hasRole(cov, 'cc'), reason: 'your CC helps here' },
  { trait: 'fireResistantMobs', when: (cov) => cov.fireNuker, caution: 'the mobs resist fire' }
]

function fitHints(spot: LevelingSpot, cov: RoleCoverage, out: Needs, mode: PlayMode): void {
  for (const h of HINTS) {
    if (!spot.traits.includes(h.trait) || !h.when(cov)) continue
    if (h.reason) out.reasons.push(h.reason)
    if (h.caution) out.cautions.push(h.caution)
  }
  // Trains: the same hedge as every other missing role, and grouped a groupmate can bring the CC.
  if (spot.traits.includes('trainRisk') && !hasRole(cov, 'cc')) {
    out.cautions.push(mode === 'group' ? 'bring CC in the group for the trains' : hedge(cov, 'trains happen and you have no CC'))
  }
}

function modeCaution(spot: LevelingSpot, mode: PlayMode): string | null {
  if (mode === 'solo' && spot.mode === 'group') return 'mostly a group camp'
  if (mode === 'group' && spot.mode === 'solo') return 'mostly run solo'
  return null
}

function nearCaution(spot: LevelingSpot, level: number): string | null {
  if (level < spot.lo) return `the band starts at ${String(spot.lo)}`
  if (level > spot.hi) return `the band ends at ${String(spot.hi)}, so it may be too easy`
  return null
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1)
}

/** "Fits: you bring the healer. Watch: needs CC." with either half dropped when empty. */
function lineOf(n: Needs): string {
  const fitPart = n.reasons.length > 0 ? `Fits: ${n.reasons.join(', ')}.` : ''
  const watch = [...n.gaps, ...n.cautions].map(lowerFirst)
  const watchPart = watch.length > 0 ? `Watch: ${watch.join(', ')}.` : ''
  return [fitPart, watchPart].filter((p) => p !== '').join(' ')
}

interface Scored {
  ranked: RankedSpot
  tier: number
}

/** Rule 1: in the band, near it, or not a candidate at all. */
function bandOf(spot: LevelingSpot, level: number): 'in' | 'near' | null {
  if (level >= spot.lo && level <= spot.hi) return 'in'
  return level >= spot.lo - NEAR_LEVELS && level <= spot.hi + NEAR_LEVELS ? 'near' : null
}

/** Rule 3's soft demotions, written into the cautions; true when either applied. */
function softDemotions(spot: LevelingSpot, input: GuideInput, n: Needs): boolean {
  const modeNote = modeCaution(spot, input.mode)
  if (modeNote) n.cautions.push(modeNote)
  const stretch = input.gear === 'fresh' && spot.lo > 1 && input.level < spot.lo + FRESH_STRETCH_LEVELS
  if (stretch) n.cautions.push('fresh gear at the bottom of the band, so start at D0')
  return modeNote !== null || stretch
}

/** 0 clean fit, 1 soft-demoted fit, 2 a needed role is missing, 3 near the band. */
function tierOf(band: 'in' | 'near', gaps: number, demoted: boolean): number {
  if (band === 'near') return 3
  if (gaps > 0) return 2
  return demoted ? 1 : 0
}

function scoreSpot(spot: LevelingSpot, input: GuideInput, ctx: { cov: RoleCoverage; arch: TrioArchetype | null }): Scored | null {
  const band = bandOf(spot, input.level)
  if (band === null) return null
  const n = needsOf(spot, ctx.cov, input.mode)
  fitHints(spot, ctx.cov, n, input.mode)
  const archetypePick = ctx.arch?.picks.includes(spot.id) === true
  if (archetypePick && ctx.arch) n.reasons.push(`a community pick for ${ctx.arch.label.toLowerCase()} trios`)
  const near = nearCaution(spot, input.level)
  const demoted = band === 'in' ? softDemotions(spot, input, n) : false
  if (near) n.cautions.unshift(near)
  const tier = tierOf(band, n.gaps.length, demoted)
  const fit: SpotFit = tier === 3 ? 'near' : tier === 2 ? 'warn' : 'fits'
  const ranked: RankedSpot = {
    spot,
    confidence: confidenceOf(spot),
    fit,
    gaps: n.gaps,
    reasons: n.reasons,
    cautions: n.cautions,
    archetypePick,
    line: lineOf(n)
  }
  return { ranked, tier }
}

function compare(a: Scored, b: Scored): number {
  const x = a.ranked
  const y = b.ranked
  return (
    a.tier - b.tier ||
    x.gaps.length - y.gaps.length ||
    CONFIDENCE_ORDER[x.confidence] - CONFIDENCE_ORDER[y.confidence] ||
    (y.spot.zem ?? -1) - (x.spot.zem ?? -1) ||
    Number(y.archetypePick) - Number(x.archetypePick) ||
    y.reasons.length - x.reasons.length ||
    x.spot.label.localeCompare(y.spot.label)
  )
}

/** The whole ranking for one set of inputs. */
export function rankSpots(raw: GuideInput, spots: readonly LevelingSpot[] = SPOTS): GuideRanking {
  // The level is clamped to 1-55 (the cap since Rulers of Kunark) here too, so a misread 99 ranks
  // as 55 rather than as nothing.
  const input = { ...raw, level: clampLevel(raw.level) ?? 1 }
  const coverage = roleCoverage(input.trio)
  const archetype = trioArchetype(coverage, input.mode)
  const scored: Scored[] = []
  for (const spot of spots) {
    const s = scoreSpot(spot, input, { cov: coverage, arch: archetype })
    if (s) scored.push(s)
  }
  scored.sort(compare)
  return { coverage, archetype, spots: scored.map((s) => s.ranked) }
}

// levelingGuide/types.ts — the shapes of the curated leveling data (spots.ts, mechanics.ts) and
// of the guide's inputs. Types only, so this file costs a bundle nothing.

/** Who a spot suits. `both` is a camp players run solo and in groups. */
export type SpotMode = 'solo' | 'group' | 'both'

/**
 * WHAT A CAMP ASKS OF A TRIO - a CLOSED vocabulary, so the ranking can test every member.
 *
 * The `needs*` members are requirements: a trio that lacks the role is warned and ranked lower,
 * never hidden. The rest are fit hints that only ever add a reason a trio suits the camp (or, for
 * `fireResistantMobs` and `trainRisk`, a thing to watch).
 */
export type SpotTrait =
  | 'needsTank'
  | 'needsHealer'
  | 'needsCC'
  | 'needsWaterBreathing'
  | 'petFriendly'
  | 'aeFriendly'
  | 'meleeFriendly'
  | 'ccFriendly'
  | 'fireResistantMobs'
  | 'trainRisk'

export const SPOT_TRAITS: readonly SpotTrait[] = [
  'needsTank',
  'needsHealer',
  'needsCC',
  'needsWaterBreathing',
  'petFriendly',
  'aeFriendly',
  'meleeFriendly',
  'ccFriendly',
  'fireResistantMobs',
  'trainRisk'
]

/** How many independent sources agree, as a word. See `confidenceOf` in spots.ts. */
export type Confidence = 'strong' | 'moderate' | 'thin'

/** One cited source. `url` is present only when the app can open it (security.ts allowlist). */
export interface GuideSource {
  label: string
  url?: string
}

export interface LevelingSpot {
  /** stable id - tests, testids and the contested-pair table key on it */
  id: string
  /** the zone as EQ Legends prints it in `You have entered X.` - the zones.ts `name` */
  zone: string
  /** what players call it, when that differs from the zone name */
  label: string
  /** the level band the sources agree on most */
  lo: number
  hi: number
  mode: SpotMode
  traits: readonly SpotTrait[]
  /** the community-reported zone experience modifier, 75 = 100%; null when none is published */
  zem: number | null
  /** the percent the wiki page itself states, when it disagrees with `zem / 75` rounding */
  zemStatedPct?: number
  /** why it is fast, one short sentence */
  why: string
  /** what to watch, one short sentence, when there is something */
  watch?: string
  /** distinct authors that recommend or measure it; low-weight SEO sites are not counted */
  independentSources: number
  sources: readonly GuideSource[]
  /** where the sources disagree, kept short */
  disagreements?: string
  /** the date the research behind this row was checked */
  lastVerified: string
}

/** The gear selector's three answers. */
export type GearTier = 'fresh' | 'dungeon' | 'planar'

/** Solo or grouped play, the guide's toggle. */
export type PlayMode = 'solo' | 'group'

/** One mechanics fact, tagged official (patch notes, the official site or FAQ) or community. */
export interface MechanicFact {
  id: string
  official: boolean
  text: string
  sources: readonly GuideSource[]
}

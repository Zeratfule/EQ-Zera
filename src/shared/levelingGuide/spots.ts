// levelingGuide/spots.ts — THE COMMUNITY LEVELING SPOTS, curated and committed.
//
// WHERE THIS COMES FROM. A research pass on 2026-11-29 read every EQ Legends leveling source that
// could be reached: the official patch notes and FAQ, the eqlwiki zone pages, eqlsource.com,
// eqlegendstools.com, itemlevel.net's route guide, real players' blogs and videos, and the forums.
// Each row below is one camp that at least one of them recommends, with what they agree on and
// where they do not.
//
// THE RULES THE DATA FOLLOWS.
//   * NO XP-PER-HOUR NUMBERS. Nobody has published a measured rate; the only figures in circulation
//     come from gold-seller sites with no method. The app measures the player's OWN rate from the
//     log instead (pace.ts), and that is the only rate the guide shows.
//   * LOW-WEIGHT SITES ARE NOT SOURCES. The SEO wiki clones and the currency sellers are neither
//     counted in `independentSources` nor linked.
//   * ZEM IS COMMUNITY-REPORTED. The values come from eqlwiki zone infoboxes (eqlsource repeats them
//     and is not counted separately for ZEM). 75 is the 100% baseline. The team chose not to publish
//     ZEMs, so the UI calls them reported, never official.
//   * EVERY URL IS OPENABLE. Each one passes `allowedExternalUrl` (tests pin it), which is why the
//     eqlwiki patch notes are linked over https even though the research cited http.
//   * `zone` IS THE GAME'S OWN SPELLING (the zones.ts row name), so a measured zone row from the
//     log joins to a spot through `zoneEntryFor`, never by a fuzzy match.
//
// Excluded on purpose: Nektropos Castle and Lake Nerius (no XP evidence yet), and the "DDD" route
// from a video title nobody could identify. Kunark zones arrive 2026-12-08 and are not here.

import type { Confidence, GuideSource, LevelingSpot } from './types'

/** The date every row below was last checked against its sources. */
export const SPOTS_VERIFIED = '2026-11-29'

const itemlevel: GuideSource = { label: 'itemlevel.net guide', url: 'https://itemlevel.net/everquest-legends-leveling-guide/' }
const ytWhere: GuideSource = { label: 'YouTube: where players level', url: 'https://youtu.be/0jByV2L0SMc' }
const ytHole: GuideSource = { label: 'YouTube: Guk vs The Hole', url: 'https://youtu.be/NPXjQQitVQo' }
const ytHate: GuideSource = { label: 'YouTube: leveling in Hate', url: 'https://youtu.be/Up9yqGVei-4' }
const perLevel: GuideSource = { label: 'eqlwiki hunting guide', url: 'https://eqlwiki.com/Per-Level_Hunting_Guide' }
const eqlsource: GuideSource = { label: 'eqlsource.com', url: 'https://eqlsource.com/dungeons' }
const tools: GuideSource = { label: 'eqlegendstools.com', url: 'https://eqlegendstools.com/zones/' }
const forum: GuideSource = { label: 'MMORPG.com forum', url: 'https://forums.mmorpg.com/discussion/511210/everquest-legends' }
const patchWiki: GuideSource = { label: 'eqlwiki patch notes', url: 'https://eqlwiki.com/Patch_Notes' }
const hammackHate: GuideSource = {
  label: 'hammackj video log',
  url: 'https://hammackj.com/videos/legendary-adventures/hate-is-the-place-to-be/'
}
const hammackSky: GuideSource = { label: 'hammackj video log', url: 'https://hammackj.com/videos/legendary-adventures/wow-this-bee/' }
const necroBlog: GuideSource = {
  label: 'The Friendly Necromancer blog',
  url: 'https://thefriendlynecromancer.blogspot.com/2026/08/dont-be-hatin-im-max-level-in-everquest.html'
}

const wiki = (page: string, label: string): GuideSource => ({ label: `eqlwiki: ${label}`, url: `https://eqlwiki.com/${page}` })
const official = (slug: string, label: string): GuideSource => ({
  label: `Official notes ${label}`,
  url: `https://www.everquestlegends.com/patch-notes/${slug}`
})

const V = SPOTS_VERIFIED

export const SPOTS: readonly LevelingSpot[] = [
  {
    id: 'newsebilis', zone: 'New Sebilis Expedition', label: 'New Sebilis Expedition', lo: 1, hi: 5, mode: 'both',
    traits: [], zem: null, why: 'The EQ Legends starting city, with its own Dungeon Crawl.',
    independentSources: 2, sources: [wiki('New_Sebilis_Expedition', 'New Sebilis'), tools],
    disagreements: 'The city is 1-5 on the wiki; the Dungeon Crawl runs to 12.', lastVerified: V
  },
  {
    id: 'crushbone', zone: 'Clan Crushbone', label: 'Crushbone', lo: 4, hi: 22, mode: 'both',
    traits: [], zem: 119, why: 'Revamped in July for 4-22, with a 9 minute respawn and no placeholders.',
    independentSources: 3, sources: [patchWiki, eqlsource, tools, itemlevel],
    disagreements: 'eqlegendstools does not tag it as an XP zone.', lastVerified: V
  },
  {
    id: 'warrens', zone: 'The Warrens', label: 'The Warrens', lo: 4, hi: 25, mode: 'solo',
    traits: [], zem: 128, why: 'The highest reported ZEM below level 25, with a respawn under 7 minutes.',
    watch: 'No route guide names it yet, so it is the least tested pick here.',
    independentSources: 2, sources: [eqlsource, tools],
    disagreements: 'The top of the band is 18 or 25 depending on the source.', lastVerified: V
  },
  {
    id: 'blackburrow', zone: 'Blackburrow', label: 'Blackburrow', lo: 5, hi: 20, mode: 'both',
    traits: ['trainRisk'], zem: 119, why: 'Revamped in June for 5-20, with placeholders removed.',
    watch: 'Gnolls are social and the respawn is slow (22 minutes), so it suits a Dungeon Crawl clear.',
    independentSources: 3, sources: [patchWiki, eqlsource, tools, itemlevel], lastVerified: V
  },
  {
    id: 'befallen', zone: 'Befallen', label: 'Befallen', lo: 10, hi: 25, mode: 'both',
    traits: ['meleeFriendly', 'aeFriendly'], zem: 119,
    why: 'Fast 4:30 respawn, no placeholders and a dense basement full of named.',
    watch: 'The May revamp put a harder population in the deepest rooms.',
    independentSources: 5, sources: [itemlevel, ytWhere, perLevel, eqlsource, tools, forum, patchWiki],
    disagreements: 'The top of the band is 20 to 25 depending on the source.', lastVerified: V
  },
  {
    id: 'upperguk', zone: 'The City of Guk', label: 'Upper Guk', lo: 9, hi: 25, mode: 'both',
    traits: ['aeFriendly'], zem: 119, why: 'Rooms packed with five or more static low-blue mobs.',
    watch: 'Runners: snare or root helps. Groups do best with a tank and a healer.',
    independentSources: 2, sources: [wiki('Upper_Guk', 'Upper Guk'), tools, perLevel],
    disagreements: 'Its ZEM was cut from 150, so older guides overstate it.', lastVerified: V
  },
  {
    id: 'unrest', zone: 'The Estate of Unrest', label: 'Unrest', lo: 10, hi: 30, mode: 'both',
    traits: ['trainRisk'], zem: 113, zemStatedPct: 150, why: 'A 7:30 respawn, and the wiki calls it a great XP zone.',
    watch: 'Trains are the main danger. Pacify or harmony makes pulls safer.',
    independentSources: 3, sources: [wiki('The_Estate_of_Unrest', 'Unrest'), tools, itemlevel],
    lastVerified: V
  },
  {
    id: 'najena', zone: 'Najena', label: 'Najena', lo: 15, hi: 30, mode: 'solo',
    traits: ['petFriendly'], zem: 119, why: 'Revamped in June with a 4:50 respawn and no placeholders.',
    watch: 'Necromancer fear-kiting and mage pets in the crystal room do well here.',
    independentSources: 3, sources: [patchWiki, eqlsource, itemlevel, tools],
    disagreements: 'Level bands differ: 15-30, 11-27 or 8-35.', lastVerified: V
  },
  {
    id: 'sola', zone: "Solusek's Eye", label: 'Sol A', lo: 16, hi: 35, mode: 'group',
    traits: ['needsTank', 'needsHealer'], zem: null,
    why: 'The bar room is called some of the best XP in the game for the late 20s and early 30s.',
    watch: 'Needs a good puller. Melee can solo the keep path at 38-40.',
    independentSources: 3, sources: [wiki('Solusek%27s_Eye', "Solusek's Eye"), tools, itemlevel],
    disagreements: 'No ZEM is published, and the wiki text may be inherited from classic.', lastVerified: V
  },
  {
    id: 'mistmoore', zone: 'Castle Mistmoore', label: 'Mistmoore', lo: 18, hi: 35, mode: 'both',
    traits: [], zem: 97, why: 'Every named now spawns every time, so XP comes with guaranteed loot.',
    watch: 'Better for loot than for raw XP.',
    independentSources: 3, sources: [official('eql-update-notes-8-18-2026', '8/18'), eqlsource, tools, itemlevel],
    disagreements: 'The top of the band is 35 or 45 depending on the source.', lastVerified: V
  },
  {
    id: 'splitpaw', zone: 'The Lair of the Splitpaw', label: 'Splitpaw', lo: 25, hi: 42, mode: 'both',
    traits: [], zem: 128, why: 'A high ZEM, five depth bands to match your power, and frequent named.',
    watch: 'The respawn is slow, so run it as a Dungeon Crawl.',
    independentSources: 3, sources: [official('eql-update-notes-7-14-2026', '7/14'), eqlsource, itemlevel],
    disagreements: 'Less popular than Lower Guk despite the higher ZEM.', lastVerified: V
  },
  {
    id: 'lowerguk', zone: 'The Ruins of Old Guk', label: 'Lower Guk', lo: 25, hi: 44, mode: 'group',
    traits: ['needsTank', 'needsHealer', 'aeFriendly'], zem: 86,
    why: 'Dense, full of named, and wide enough that you rarely change zones.',
    watch: 'See-invis undead and DoT casters punish squishy solo trios.',
    independentSources: 4, sources: [itemlevel, ytWhere, wiki('Lower_Guk', 'Lower Guk'), eqlsource, tools],
    disagreements: 'Popular for density and loot, not ZEM. Bands run from 25-43 to 35-50.', lastVerified: V
  },
  {
    id: 'kedge', zone: 'Kedge Keep', label: 'Kedge Keep', lo: 37, hi: 50, mode: 'both',
    traits: ['needsWaterBreathing', 'aeFriendly'], zem: 139, why: 'The highest reported ZEM of any zone.',
    watch: 'Drowning is fast. AE also hits mobs in the rooms above and below.',
    independentSources: 3, sources: [wiki('Kedge_Keep', 'Kedge Keep'), eqlsource, tools, ytWhere, patchWiki],
    disagreements: 'The low end is 20, 32 or 37, and a June note says its ZEM never changed.', lastVerified: V
  },
  {
    id: 'solb', zone: "Nagafen's Lair", label: 'Sol B', lo: 43, hi: 47, mode: 'both',
    traits: ['fireResistantMobs'], zem: 86, why: 'Imps and lava duct crawlers pay well per kill.',
    watch: 'Giants respawn slowly, and the mobs resist fire.',
    independentSources: 2, sources: [itemlevel, eqlsource, tools],
    disagreements: 'A low ZEM against its strong per-kill reputation.', lastVerified: V
  },
  {
    id: 'hole', zone: 'The Ruins of Old Paineel', label: 'The Hole', lo: 40, hi: 50, mode: 'both',
    traits: ['ccFriendly'], zem: 128, why: 'A high ZEM, a 7:48 respawn and mobs around 50 in the city and castle.',
    watch: 'Levitate fails past the first ledge. Entry needs lockpicking or an evil-race key.',
    independentSources: 3, sources: [wiki('The_Hole', 'The Hole'), eqlsource, tools, ytHole, patchWiki],
    lastVerified: V
  },
  {
    id: 'fear', zone: 'The Plane of Fear', label: 'Plane of Fear', lo: 46, hi: 50, mode: 'both',
    traits: ['needsCC', 'needsHealer'], zem: 82.5, why: 'Mobs have less HP than in Hate, and planar gear drops from the same kills.',
    independentSources: 2,
    sources: [itemlevel, eqlsource, tools, official('eql-update-notes-11-10-2026', '11/10')],
    disagreements: 'itemlevel prefers Fear; the players who wrote up their runs leveled in Hate.', lastVerified: V
  },
  {
    id: 'hate', zone: 'The Plane of Hate', label: 'Plane of Hate', lo: 46, hi: 50, mode: 'solo',
    traits: ['petFriendly'], zem: 86,
    why: 'The best-documented 46-50 spot: two players leveled through it solo, with planar gear on the way.',
    watch: 'Pull into rooms, not hallways. One player ran D1 because higher tiers killed too slowly.',
    independentSources: 4, sources: [hammackHate, necroBlog, ytHate, itemlevel],
    lastVerified: V
  },
  {
    id: 'sky', zone: 'The Plane of Sky', label: 'Plane of Sky', lo: 46, hi: 50, mode: 'solo',
    traits: [], zem: null, why: 'Island clears in a solo instance, and Sky also gates the class quests.',
    watch: 'The Murderbee was made easier in solo instances in August.',
    independentSources: 2, sources: [hammackSky, tools],
    disagreements: 'eqlegendstools does not tag it as an XP zone.', lastVerified: V
  }
]

/**
 * CONFIDENCE FROM THE INDEPENDENT-SOURCE COUNT. Four or more distinct authors is strong, three is
 * moderate, fewer is thin. The count excludes the low-weight sites and does not count eqlsource
 * separately from eqlwiki for ZEM.
 */
export function confidenceOf(spot: Pick<LevelingSpot, 'independentSources'>): Confidence {
  if (spot.independentSources >= 4) return 'strong'
  if (spot.independentSources === 3) return 'moderate'
  return 'thin'
}

/** ZEM as the percent players quote: 119 -> 159 (75 is 100%). */
export function zemPercent(zem: number): number {
  return Math.round((zem / 75) * 100)
}

/**
 * The percent a spot card shows: the wiki's own stated percent when the row carries one, else the
 * arithmetic. Unrest is the one case: its page reads `113 (150%)` verbatim, and 113/75 rounds to
 * 151, so the displayed value is probably rounded from 112.5. Neither number is guessed over.
 */
export function spotZemPercent(spot: Pick<LevelingSpot, 'zem' | 'zemStatedPct'>): number | null {
  if (spot.zem === null) return null
  return spot.zemStatedPct ?? zemPercent(spot.zem)
}

/**
 * THE CONTESTED PAIR, stated as data so the UI says it whenever both spots are on screen. The two
 * camps are the 46-50 picks and the sources split on them in opposite directions.
 */
export const CONTESTED_PAIRS: readonly { ids: readonly [string, string]; text: string }[] = [
  {
    ids: ['hate', 'fear'],
    text:
      'Sources split on Hate vs Fear. itemlevel prefers Fear because its mobs have less HP. ' +
      'The players who wrote up real runs leveled in Hate. Try both and keep the one your trio kills faster in.'
  }
]

/** The contested-pair note to show when BOTH of its spots are in `ids`, else null. */
export function contestedNote(ids: readonly string[]): string | null {
  return CONTESTED_PAIRS.find((p) => p.ids.every((id) => ids.includes(id)))?.text ?? null
}

/** Spot by id. */
export function spotById(id: string): LevelingSpot | undefined {
  return SPOTS.find((s) => s.id === id)
}

// levelingGuide/mechanics.ts — the leveling mechanics, split into what the developers have
// confirmed and what only the community says. Each fact names its source; a source the app may
// open (security.ts allowlist) carries a URL, the rest are named in words.
//
// "Official" means the developers said it: the patch notes, the official site, or the team FAQ
// (reproduced on eqprogression.com). eqlwiki's patch-notes page counts as official when it mirrors
// a developer note, which is the only way some beta-era notes survive.

import type { GuideSource, MechanicFact } from './types'

const faq: GuideSource = { label: 'Official FAQ (reproduced on eqprogression.com)' }
const site: GuideSource = { label: 'everquestlegends.com' }
const patchWiki: GuideSource = { label: 'eqlwiki patch notes', url: 'https://eqlwiki.com/Patch_Notes' }
const notes = (slug: string, label: string): GuideSource => ({
  label: `Official notes ${label}`,
  url: `https://www.everquestlegends.com/patch-notes/${slug}`
})
const eqltools: GuideSource = { label: 'eqltools.com (client-observed)' }
const itemlevel: GuideSource = { label: 'itemlevel.net guide', url: 'https://itemlevel.net/everquest-legends-leveling-guide/' }
const forum: GuideSource = { label: 'MMORPG.com forum', url: 'https://forums.mmorpg.com/discussion/511210/everquest-legends' }
const hammack: GuideSource = {
  label: 'hammackj video log',
  url: 'https://hammackj.com/videos/legendary-adventures/hate-is-the-place-to-be/'
}

export const MECHANICS: readonly MechanicFact[] = [
  { id: 'hell', official: true, text: 'No hell levels. The XP curve is smooth all the way to 50 (stated before Rulers of Kunark raised the cap to 55).', sources: [faq] },
  { id: 'mods', official: true, text: 'Class and race XP modifiers are gone, so every trio levels at the same base rate.', sources: [faq] },
  { id: 'cap', official: true, text: 'Groups cap at 4 players and raids at 8.', sources: [site] },
  {
    id: 'groupBonus',
    official: true,
    text: 'Grouping gives a small XP bonus (since August 18). Its size was never published.',
    sources: [notes('eql-update-notes-8-18-2026', '8/18')]
  },
  { id: 'difficulty', official: true, text: 'A higher difficulty tier gives more XP. The developers did not say how much.', sources: [faq] },
  {
    id: 'charges',
    official: true,
    text: 'Instance charges: you hold at most 2, regain 1 per hour, and spend 1 to enter a personal instance.',
    sources: [patchWiki]
  },
  {
    id: 'crawl',
    official: true,
    text: 'A Dungeon Crawl does not respawn and pays XP and motes on completion. The easier the zone is for you, the smaller the payout.',
    sources: [patchWiki]
  },
  { id: 'motes', official: true, text: 'Motes only drop from kills that gave you XP.', sources: [patchWiki] },
  {
    id: 'loot',
    official: true,
    text: 'Loot rolls at the tier or higher: D1 drops +1 or better, D4 drops +4 or better.',
    sources: [notes('eql-update-notes-7-29-2026', '7/29')]
  },
  { id: 'pets', official: true, text: 'Pets now reach your own level (October 13).', sources: [patchWiki] },
  {
    id: 'reincarnation',
    official: true,
    text: 'Reincarnation resets all three classes to level 1, so the climb to the level cap (55 since Rulers of Kunark) is a repeat loop.',
    sources: [notes('eql-update-notes-11-10-2026', '11/10')]
  },
  {
    id: 'zem',
    official: false,
    text: 'Zone XP modifiers (ZEM, 75 = 100%) come from eqlwiki zone pages. The team chose not to publish them.',
    sources: [
      { label: 'eqlwiki: ZEM list', url: 'https://eqlwiki.com/Recommended_Levels_and_ZEM_List' },
      { label: 'eqlwiki: Kedge Keep', url: 'https://eqlwiki.com/Kedge_Keep' }
    ]
  },
  {
    id: 'tierXp',
    official: false,
    text: 'How much more XP each tier gives is disputed: measured guesses run from about +10% to +60%, and one guide says it barely changes.',
    sources: [eqltools, itemlevel]
  },
  {
    id: 'tierHp',
    official: false,
    text: 'Mob HP rises about 10-15% per tier, close to the XP gain, so a tier only pays if you still kill fast.',
    sources: [eqltools]
  },
  {
    id: 'soloTuning',
    official: false,
    text: 'Solo instances have weaker trash but pay a little less XP per kill than multiplayer ones.',
    sources: [eqltools]
  },
  {
    id: 'soloVsGroup',
    official: false,
    text: 'Players found solo faster for XP per hour and groups better for camping named, before the group bonus fix.',
    sources: [forum]
  },
  {
    id: 'gearTier',
    official: false,
    text: 'Stay at D0-D2 on a first run and move to D3-D4 once you have planar gear.',
    sources: [itemlevel, hammack]
  },
  { id: 'hotZones', official: false, text: 'No hot zone system appears in the patch notes or the FAQ.', sources: [patchWiki, faq] }
]

/** The two halves the panel lists, developers first. */
export const OFFICIAL_MECHANICS: readonly MechanicFact[] = MECHANICS.filter((m) => m.official)
export const COMMUNITY_MECHANICS: readonly MechanicFact[] = MECHANICS.filter((m) => !m.official)

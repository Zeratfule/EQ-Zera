// levelingGuideData.test.mts — the Level Guide's committed knowledge (src/shared/levelingGuide):
// every spot joins the zone table by the game's own spelling, every source can be opened, the
// low-weight sites never appear, the ZEM arithmetic is the community's, and the stored inputs
// degrade instead of erroring.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXTERNAL_LINK_ALLOWLIST, allowedExternalUrl } from '../src/main/security'
import { zoneEntryFor } from '../src/shared/zones'
import { SPOTS, SPOTS_VERIFIED, confidenceOf, spotZemPercent, zemPercent } from '../src/shared/levelingGuide/spots'
import { COMMUNITY_MECHANICS, MECHANICS, OFFICIAL_MECHANICS } from '../src/shared/levelingGuide/mechanics'
import { SPOT_TRAITS, type GuideSource } from '../src/shared/levelingGuide/types'
import { GEAR_TIERS, KUNARK_DATE, kunarkApplies, kunarkNote, tierText } from '../src/shared/levelingGuide/advice'
import {
  DEFAULT_GUIDE_PREFS,
  EMPTY_GUIDE_OVERRIDE,
  NO_CHARACTER_KEY,
  overrideFor,
  sanitizeGuideOverride,
  sanitizeGuidePrefs
} from '../src/shared/levelingGuide/form'

const allSources = (): GuideSource[] => [...SPOTS.flatMap((s) => s.sources), ...MECHANICS.flatMap((m) => m.sources)]

test('every spot names its zone the way the game prints it, and joins the zone table by that name', () => {
  for (const s of SPOTS) {
    assert.equal(zoneEntryFor(s.zone)?.name, s.zone, `${s.id}: "${s.zone}" is not a zones.ts row name`)
  }
})

test('every spot is well formed: unique id, a band inside 1-50, a closed trait vocabulary, dated', () => {
  const seen = new Set<string>()
  for (const s of SPOTS) {
    assert.ok(!seen.has(s.id), `duplicate id ${s.id}`)
    seen.add(s.id)
    assert.ok(s.lo >= 1 && s.hi <= 50 && s.lo <= s.hi, `${s.id} band ${String(s.lo)}-${String(s.hi)}`)
    for (const t of s.traits) assert.ok(SPOT_TRAITS.includes(t), `${s.id}: unknown trait ${t}`)
    assert.equal(s.lastVerified, SPOTS_VERIFIED)
    assert.ok(s.sources.length > 0, `${s.id} cites nothing`)
    assert.ok(s.why.length > 0 && !s.why.includes('\n'))
  }
  assert.equal(SPOTS_VERIFIED, '2026-11-29')
})

test('no XP-per-hour number appears anywhere in the curated copy', () => {
  for (const s of SPOTS) {
    for (const text of [s.why, s.watch ?? '', s.disagreements ?? '']) {
      assert.ok(!/\/hr|per hour|lvl\/|levels? an hour/i.test(text), `${s.id}: ${text}`)
    }
  }
})

test('every linked source is https and passes the external-link allowlist', () => {
  for (const src of allSources()) {
    if (src.url === undefined) continue
    assert.ok(src.url.startsWith('https://'), src.url)
    assert.equal(allowedExternalUrl(src.url), new URL(src.url).href, `${src.url} would not open`)
  }
})

test('the low-weight SEO and seller sites are never cited', () => {
  const banned = [
    'ggwtb.com',
    'iggm.com',
    'everquestlegends.wiki',
    'everquestlegends.online',
    'everquest-legends-wiki.wiki',
    'everquestlegendswiki.wiki',
    'eqlegends.wiki',
    'eqlforge.com',
    'everquestguides.com',
    'xm2514-svg.github.io'
  ]
  for (const src of allSources()) {
    const text = `${src.url ?? ''} ${src.label}`.toLowerCase()
    for (const b of banned) assert.ok(!text.includes(b), `${src.label} cites ${b}`)
  }
})

test('each host the guide added to the allowlist is one the guide actually links', () => {
  const added = [
    'itemlevel.net',
    'forums.mmorpg.com',
    'hammackj.com',
    'thefriendlynecromancer.blogspot.com',
    'eqlsource.com',
    'eqlegendstools.com',
    'youtu.be'
  ]
  const linked = new Set(allSources().flatMap((s) => (s.url ? [new URL(s.url).hostname] : [])))
  for (const host of added) {
    assert.ok(EXTERNAL_LINK_ALLOWLIST.some((r) => r.host === host), `${host} is not on the allowlist`)
    assert.ok(linked.has(host), `${host} is allowlisted but never linked`)
  }
  // …and scoped to a path, never host-wide.
  for (const rule of EXTERNAL_LINK_ALLOWLIST.filter((r) => added.includes(r.host))) {
    assert.ok(rule.pathPrefix !== undefined, `${rule.host} should be path-scoped`)
  }
})

test('ZEM reads as the percent players quote, with 75 as 100%', () => {
  assert.equal(zemPercent(75), 100)
  assert.equal(zemPercent(119), 159)
  assert.equal(zemPercent(139), 185)
  assert.equal(zemPercent(82.5), 110)
  assert.equal(zemPercent(128), 171)
})

test('every spot carries the research ZEM and shows the percent the research quotes', () => {
  // The research file's ZEM table (eqlwiki infoboxes, 2026-11-29), value and quoted percent, for
  // EVERY committed spot. null = no ZEM published. Unrest's page reads `113 (150%)` verbatim.
  const RESEARCH: Record<string, [number | null, number | null]> = {
    newsebilis: [null, null],
    crushbone: [119, 159],
    warrens: [128, 171],
    blackburrow: [119, 159],
    befallen: [119, 159],
    upperguk: [119, 159],
    unrest: [113, 150],
    najena: [119, 159],
    sola: [null, null],
    mistmoore: [97, 129],
    splitpaw: [128, 171],
    lowerguk: [86, 115],
    kedge: [139, 185],
    solb: [86, 115],
    hole: [128, 171],
    fear: [82.5, 110],
    hate: [86, 115],
    sky: [null, null]
  }
  assert.deepEqual(SPOTS.map((s) => s.id).sort(), Object.keys(RESEARCH).sort())
  for (const s of SPOTS) {
    const [zem, pct] = RESEARCH[s.id]
    assert.equal(s.zem, zem, `${s.id} ZEM`)
    assert.equal(spotZemPercent(s), pct, `${s.id} percent`)
  }
})

test('no spot or mechanic repeats a claim that traces only to a low-weight or seller site', () => {
  // Phrases from the excluded sources: the seller's solo-D4 and levels-per-hour figures, the SEO
  // wikis' linear +20%/tier and 2-3x group claims, and their "best 10-20 zone" ranking of Unrest.
  const tells = [/strong gear/i, /solo d4/i, /d4 solo/i, /level an hour/i, /\+20%/, /2-3x/i, /best 10-20/i, /first for 10-20/i, /some say it works/i]
  const copy = [
    ...SPOTS.flatMap((s) => [s.why, s.watch ?? '', s.disagreements ?? '']),
    ...MECHANICS.map((m) => m.text)
  ]
  for (const text of copy) for (const t of tells) assert.ok(!t.test(text), `${t.source}: ${text}`)
})

test('confidence comes from the independent-source count', () => {
  assert.equal(confidenceOf({ independentSources: 5 }), 'strong')
  assert.equal(confidenceOf({ independentSources: 4 }), 'strong')
  assert.equal(confidenceOf({ independentSources: 3 }), 'moderate')
  assert.equal(confidenceOf({ independentSources: 2 }), 'thin')
  assert.equal(confidenceOf(SPOTS.find((s) => s.id === 'befallen') ?? { independentSources: 0 }), 'strong')
  assert.equal(confidenceOf(SPOTS.find((s) => s.id === 'hate') ?? { independentSources: 0 }), 'strong')
})

test('the mechanics panel splits official from community, and every fact cites something', () => {
  assert.equal(OFFICIAL_MECHANICS.length + COMMUNITY_MECHANICS.length, MECHANICS.length)
  assert.ok(OFFICIAL_MECHANICS.length > 0 && COMMUNITY_MECHANICS.length > 0)
  for (const m of MECHANICS) assert.ok(m.sources.length > 0, m.id)
  const official = new Set(OFFICIAL_MECHANICS.map((m) => m.id))
  for (const id of ['hell', 'mods', 'cap', 'groupBonus', 'charges', 'crawl']) assert.ok(official.has(id), id)
  assert.ok(!official.has('zem'), 'ZEMs are community-reported')
  // The ZEM fact cites the eqlwiki pages the values come from, not the patch notes.
  const zem = MECHANICS.find((m) => m.id === 'zem')
  assert.ok(zem?.sources.every((s) => s.url?.startsWith('https://eqlwiki.com/') && !s.url.includes('Patch_Notes')))
  assert.equal(MECHANICS.find((m) => m.id === 'hotZones')?.text, 'No hot zone system appears in the patch notes or the FAQ.')
})

test('the Kunark note depends on the date: coming before December 8, out on and after it', () => {
  const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h).getTime()
  assert.match(kunarkNote(at(2026, 11, 29)), /arrives December 8, 2026/)
  assert.match(kunarkNote(at(2026, 12, 7, 23)), /arrives December 8, 2026/)
  assert.match(kunarkNote(at(2026, 12, 8, 0)), /is out, so the 35-50 picks here may be out of date/)
  assert.match(kunarkNote(at(2026, 12, 8, 0)), /no picks for levels 51-55/, 'the cap is 55 since Kunark, and the guide says it stops at 50')
  assert.match(kunarkNote(at(2027, 1, 15)), /is out/)
  assert.equal(KUNARK_DATE, '2026-12-08')
})

test('gear maps to the community tier advice, and Kunark applies from 30 up', () => {
  assert.deepEqual(GEAR_TIERS.map((g) => [g.id, tierText(g)]), [
    ['fresh', 'D0-D1'],
    ['dungeon', 'D1-D2'],
    ['planar', 'D3-D4']
  ])
  assert.equal(kunarkApplies(29), false)
  assert.equal(kunarkApplies(35), true)
})

test('stored inputs degrade to the defaults, never throw', () => {
  for (const junk of [null, undefined, 3, 'x', [], { gear: 'mythic', mode: 'raid' }]) {
    assert.deepEqual(sanitizeGuidePrefs(junk), DEFAULT_GUIDE_PREFS)
  }
  assert.deepEqual(sanitizeGuidePrefs({ gear: 'planar', mode: 'group' }), { gear: 'planar', mode: 'group' })
  for (const junk of [null, 'x', [], { level: 'ten', trio: ['WAR'] }, { level: 20, trio: null }, { logPath: '', level: 20 }]) {
    assert.deepEqual(sanitizeGuideOverride(junk), EMPTY_GUIDE_OVERRIDE)
  }
  const log = 'C:/EQ/Logs/eqlog_Primitive_freeport.txt'
  // 99 clamps to the cap: 55 since Rulers of Kunark (2026-12-08; it was 50 before).
  assert.deepEqual(sanitizeGuideOverride({ logPath: log, level: 99, trio: ['WAR', 'XYZ', null] }), {
    logPath: log,
    level: 55,
    trio: ['WAR', null, null]
  })
  assert.deepEqual(sanitizeGuideOverride({ logPath: log, level: 0.4, trio: null }), { logPath: log, level: 1, trio: null })
})

test('an override written for one character does not follow a character switch', () => {
  const mine = { logPath: 'C:/EQ/Logs/eqlog_Primitive_freeport.txt', level: 20, trio: null }
  assert.deepEqual(overrideFor(mine, mine.logPath), mine)
  assert.deepEqual(overrideFor(mine, 'C:/EQ/Logs/eqlog_Altoon_freeport.txt'), EMPTY_GUIDE_OVERRIDE)
  assert.deepEqual(overrideFor(mine, NO_CHARACTER_KEY), EMPTY_GUIDE_OVERRIDE)
  // With no character active the guide still works as a planner, under its own key.
  const planner = { logPath: NO_CHARACTER_KEY, level: 30, trio: null }
  assert.deepEqual(overrideFor(planner, NO_CHARACTER_KEY), planner)
})

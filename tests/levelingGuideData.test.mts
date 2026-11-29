// levelingGuideData.test.mts — the Level Guide's committed knowledge (src/shared/levelingGuide):
// every spot joins the zone table by the game's own spelling, every source can be opened, the
// low-weight sites never appear, the ZEM arithmetic is the community's, and the stored inputs
// degrade instead of erroring.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXTERNAL_LINK_ALLOWLIST, allowedExternalUrl } from '../src/main/security'
import { zoneEntryFor } from '../src/shared/zones'
import { SPOTS, SPOTS_VERIFIED, confidenceOf, zemPercent } from '../src/shared/levelingGuide/spots'
import { COMMUNITY_MECHANICS, MECHANICS, OFFICIAL_MECHANICS } from '../src/shared/levelingGuide/mechanics'
import { SPOT_TRAITS, type GuideSource } from '../src/shared/levelingGuide/types'
import { GEAR_TIERS, kunarkApplies, tierText } from '../src/shared/levelingGuide/advice'
import {
  DEFAULT_GUIDE_PREFS,
  EMPTY_GUIDE_OVERRIDE,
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
    'www.youtube.com'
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
  // Spot-check the research table against the committed rows.
  const zem = (id: string): number | null | undefined => SPOTS.find((s) => s.id === id)?.zem
  assert.equal(zem('kedge'), 139)
  assert.equal(zem('lowerguk'), 86)
  assert.equal(zem('fear'), 82.5)
  assert.equal(zem('sola'), null)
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
  for (const junk of [null, 'x', [], { level: 'ten', trio: ['WAR'] }]) {
    assert.deepEqual(sanitizeGuideOverride(junk), EMPTY_GUIDE_OVERRIDE)
  }
  assert.deepEqual(sanitizeGuideOverride({ level: 99, trio: ['WAR', 'XYZ', null] }), { level: 50, trio: ['WAR', null, null] })
  assert.deepEqual(sanitizeGuideOverride({ level: 0.4, trio: null }), { level: 1, trio: null })
})

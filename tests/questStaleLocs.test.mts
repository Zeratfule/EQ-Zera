// REBUILT-ZONE /LOCS (Rulers of Kunark, 2026-12-08): Cabilis (East and West joined) and Firiona Vie
// (now Tomar's Terrorfields) were rebuilt, so every wiki /loc written for them predates the rebuild.
// shared/questStaleLocs.ts says so; QuestLocChip dims those chips and drops their map marker, and
// QuestPage carries the one-line note.
//
// Run: `npm test`.

import test from 'node:test'
import assert from 'node:assert/strict'
import { isStaleLoc, questStaleLocNote, staleLocNote, staleLocNoteFor } from '../src/shared/questStaleLocs'
import { QUEST_CATALOG } from '../src/renderer/src/features/quests/questSearch'

const DASHES = /[–—]/
const AT = { ns: 1, ew: 2 }

test('every spelling of the two rebuilt zones is stale; other zones are not', () => {
  for (const z of ['East Cabilis', 'West Cabilis', 'Cabilis', 'Cabilis East', 'cabeast', 'cabwest']) {
    assert.equal(staleLocNote(z), 'Cabilis was rebuilt in Rulers of Kunark; this /loc is from before the rebuild.', z)
  }
  for (const z of ['Firiona Vie', "Tomar's Terrorfields", 'firiona']) assert.match(staleLocNote(z) ?? '', /Tomar's Terrorfields/, z)
  for (const z of ['Field of Bone', 'Lake of Ill Omen', 'East Freeport', '', undefined, null]) assert.equal(staleLocNote(z), null, String(z))
  for (const z of ['cabeast', 'firiona']) assert.doesNotMatch(staleLocNote(z) ?? '', DASHES, 'copy: no em or en dash')
})

test('only a POINT is stale; a zone-only place is still right; an unstated zone reads as the start zone', () => {
  assert.equal(isStaleLoc({ zone: 'cabeast', loc: AT }), true)
  assert.equal(isStaleLoc({ zone: 'cabeast' }), false, 'opening the zone is still correct')
  assert.equal(isStaleLoc({ zoneName: 'Firiona Vie', loc: AT }), true)
  assert.equal(isStaleLoc({ zone: 'fieldofbone', loc: AT }, 'East Cabilis'), false, 'a stated zone wins')
  assert.equal(isStaleLoc({ loc: AT }, 'East Cabilis'), true)
  assert.equal(staleLocNoteFor({ loc: AT }, 'Qeynos Hills'), null)
})

test('the page note: a quest starting in a rebuilt zone, or any stale point on the page', () => {
  assert.equal(
    questStaleLocNote({ startZone: 'West Cabilis' }, [{ loc: AT }]),
    'Cabilis was rebuilt in Rulers of Kunark; the /locs on this page are from before the rebuild.'
  )
  assert.equal(questStaleLocNote({ startZone: 'Field of Bone' }), null)
  // Written after the rebuild with no /locs at all: no note (Patriarch Armor Quest, 2026-12-09).
  assert.equal(questStaleLocNote({ startZone: 'Cabilis' }), null)
  assert.equal(questStaleLocNote({ startZone: 'East Cabilis' }, [{ zone: 'Field of Bone', loc: AT }]), null)
  assert.match(questStaleLocNote({ startZone: 'Field of Bone' }, [{ zone: 'firiona', loc: AT }]) ?? '', /^Some \/locs on this page/)
  assert.equal(questStaleLocNote({ startZone: 'Field of Bone' }, [{ zone: 'firiona' }]), null)
  // Off the committed catalog: every quest starting in the three old zone names carries the note
  // once it has an unzoned /loc (which reads as being in its start zone).
  const old = QUEST_CATALOG.filter((q) => /^(East Cabilis|West Cabilis|Firiona Vie)$/.test(q.startZone ?? ''))
  assert.ok(old.length >= 50, `quests starting there: ${String(old.length)}`)
  for (const q of old) assert.notEqual(questStaleLocNote(q, [{ loc: AT }]), null, q.page)
})

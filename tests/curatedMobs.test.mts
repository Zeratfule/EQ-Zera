// Hand-built mob profiles (scripts/sources/curatedMobs.ts): mobs the wiki has no page for, so
// the scraped catalog could never list them (Kremmel, 2026-12-21: Investigator Zeroszh).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CURATED_MOBS, withCuratedMobs } from '../scripts/sources/curatedMobs.ts'
import { mobKey } from '../src/main/mobLookupParse.ts'
import { itemKey } from '../src/main/itemsDb.ts'
import type { MobData, MobEntry } from '../src/shared/types.ts'

const catalog = JSON.parse(
  readFileSync(new URL('../src/renderer/src/data/eqlegends/mobs.json', import.meta.url), 'utf8')
) as MobData
const items = JSON.parse(
  readFileSync(new URL('../src/main/data/items.json', import.meta.url), 'utf8')
).items as Record<string, { dropsFrom?: { mob: string; zone?: string }[] }>

test('every curated row is in the committed catalog, exactly', () => {
  for (const c of CURATED_MOBS) {
    const row = catalog.mobs.find((m) => m.page === c.page)
    assert.deepEqual(row, c, `${c.name} missing or stale in mobs.json; run scrape:mobs`)
  }
})

test('the committed catalog stays sorted by page with the curated rows merged in', () => {
  const pages = catalog.mobs.map((m) => m.page)
  assert.deepEqual(
    pages,
    [...pages].sort((a, b) => a.localeCompare(b))
  )
})

test('every curated fact is stated by an item page in the committed item corpus', () => {
  for (const c of CURATED_MOBS) {
    assert.ok(c.docPages?.length, `${c.name} needs docPages`)
    for (const drop of c.drops ?? []) {
      const it = items[itemKey(drop)]
      assert.ok(it, `${drop} (a drop of ${c.name}) is not in items.json`)
      const edge = it.dropsFrom?.find((d) => mobKey(d.mob) === mobKey(c.name))
      assert.ok(edge, `${drop}'s page does not name ${c.name} as a source`)
      for (const z of c.zones ?? [])
        assert.ok(edge.zone === z, `${drop} puts ${c.name} in ${edge.zone}`)
    }
    for (const doc of c.docPages ?? [])
      assert.ok(items[itemKey(doc)], `docPage ${doc} not in items.json`)
    assert.equal(c.level, undefined, 'no page states a level for a curated mob yet; never guess')
  }
})

test('Investigator Zeroszh: Howling Stones, his two drops', () => {
  const z = catalog.mobs.find((m) => m.name === 'Investigator Zeroszh')
  assert.ok(z)
  assert.deepEqual(z.zones, ['Howling Stones'])
  assert.deepEqual([...(z.drops ?? [])].sort(), ['Boots of Concentration', 'Guise of the Hunter'])
})

test('a wiki page with the same name supersedes the curated row', () => {
  const scraped: MobEntry[] = [
    { page: 'B Mob', name: 'b mob' },
    { page: 'Investigator Zeroszh', name: 'Investigator Zeroszh', level: '55' }
  ]
  const r = withCuratedMobs(scraped, [{ page: 'Investigator Zeroszh', name: 'Investigator Zeroszh' }])
  assert.deepEqual(r.superseded, ['Investigator Zeroszh'])
  assert.equal(r.mobs.filter((m) => m.name === 'Investigator Zeroszh').length, 1)
  assert.equal(r.mobs.find((m) => m.name === 'Investigator Zeroszh')?.level, '55')
})

test('re-merging is idempotent: an earlier curated row is replaced, never doubled', () => {
  const once = withCuratedMobs([{ page: 'A Mob', name: 'a mob' }]).mobs
  const twice = withCuratedMobs(once).mobs
  assert.deepEqual(twice, once)
})

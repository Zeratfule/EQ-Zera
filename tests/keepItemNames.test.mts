// scripts/sources/keepItemNames.ts: a name the app once answered for keeps answering after the wiki
// renames the page or stops stating the in-game name.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepItemNames } from '../scripts/sources/keepItemNames'

test('a page titled for which one it is keeps the name the game prints', () => {
  const was = { 'elm bow': { page: 'Elm Bow (Silk)', name: 'Elm Bow' }, 'elm bow (silk)': { page: 'Elm Bow (Silk)', name: 'Elm Bow' } }
  const out = keepItemNames({ 'elm bow (silk)': { page: 'Elm Bow (Silk)' }, 'words (azia)': { page: 'Words (Azia)' } }, was, {})
  assert.equal(out['elm bow']?.page, 'Elm Bow (Silk)')
  assert.equal(out['elm bow (silk)']?.name, 'Elm Bow')
  assert.equal(out['words (azia)']?.name, undefined, 'never stated, never invented')
})

test('a name the wiki has given a page of its own belongs to that page', () => {
  const was = { essence: { page: 'Essence (Wormwood)', name: 'Essence' }, 'essence (wormwood)': { page: 'Essence (Wormwood)', name: 'Essence' } }
  const out = keepItemNames({ essence: { page: 'Essence' }, 'essence (wormwood)': { page: 'Essence (Wormwood)' } }, was, {})
  assert.equal(out.essence?.page, 'Essence')
  assert.equal(out['essence (wormwood)']?.name, undefined)
})

test('a renamed page answers to its old name, unless something else does now', () => {
  const was = { 'black crown': { page: 'Black Crown' }, tin: { page: 'Tin' }, gone: { page: 'Gone' } }
  const now = { 'a black crown': { page: 'A Black Crown' }, tin: { page: 'Tin' } }
  const out = keepItemNames(now, was, { 'black crown': 'A Black Crown', tin: 'A Black Crown' })
  assert.deepEqual(out['black crown'], { page: 'A Black Crown', formerName: 'Black Crown' })
  assert.equal(out.tin?.page, 'Tin')
  assert.equal(out.gone, undefined, 'a page that is simply gone stays gone')
  assert.deepEqual(keepItemNames(out, was, { 'black crown': 'A Black Crown' }), out, 'running it twice changes nothing')
})

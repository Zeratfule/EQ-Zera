// bundledJson.test.mts - the big corpora that ship as files beside the main bundle (perf plan M2):
// src/main/data/bundledJsonFiles.ts (what the build emits) and src/main/data/bundledJson.ts (how
// the app finds and reads them).
//
//   * THE BUILD EMITS EVERY ENTRY: `bundledJsonEmits`, the function electron.vite.config.ts calls,
//     yields `data/<name>.json` for each name, and each one parses back to its committed source.
//   * A BUILT OUTPUT, WHEN ONE IS ON DISK, HAS THEM ALL: out/ and out-e2e/ are checked if present,
//     so a build that drifted from the list is caught by the next `npm test` after it.
//   * THE SOURCE TREE FINDS THE COMMITTED FILES, the reads are shared, and warming is one corpus
//     per deferred turn.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUNDLED_JSON_FILES, bundledJsonEmits, type BundledJsonName } from '../src/main/data/bundledJsonFiles'
import { bundledJson, bundledJsonLoaded, bundledJsonPath, warmBundledJson } from '../src/main/data/bundledJson'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DATA = join(ROOT, 'src', 'main', 'data')
const NAMES = Object.keys(BUNDLED_JSON_FILES) as BundledJsonName[]

test('the build emits data/<name>.json for every entry, each one the committed data', () => {
  const emits = bundledJsonEmits((rel) => readFileSync(join(DATA, rel), 'utf8'))
  assert.deepEqual(
    emits.map((e) => e.fileName).sort(),
    NAMES.map((n) => `data/${n}.json`).sort()
  )
  for (const name of NAMES) {
    const emitted = emits.find((e) => e.fileName === `data/${name}.json`)
    assert.ok(emitted)
    const committed: unknown = JSON.parse(readFileSync(join(DATA, BUNDLED_JSON_FILES[name]), 'utf8'))
    assert.deepEqual(JSON.parse(emitted.source), committed, `${name} round-trips`)
  }
})

test('a built output on disk carries every corpus beside its main bundle', () => {
  for (const out of ['out', 'out-e2e']) {
    const main = join(ROOT, out, 'main')
    // Only a build made since this feature landed has a data/ dir; an older one is not drift.
    if (!existsSync(join(main, 'data'))) continue
    for (const name of NAMES) {
      assert.ok(existsSync(join(main, 'data', `${name}.json`)), `${out}/main/data/${name}.json is missing`)
    }
  }
})

test('the source tree resolves every corpus to its committed file', () => {
  for (const name of NAMES) {
    assert.equal(bundledJsonPath(name), join(DATA, BUNDLED_JSON_FILES[name]))
  }
})

test('a read is parsed once and shared, and warming reads one corpus per deferred turn', () => {
  const queue: (() => void)[] = []
  warmBundledJson(['resistBaseline', 'messageOverlayBaseline'], (fn) => queue.push(fn))
  assert.equal(bundledJsonLoaded().includes('resistBaseline'), false, 'nothing is read synchronously')
  queue.shift()?.()
  assert.equal(bundledJsonLoaded().includes('resistBaseline'), true)
  assert.equal(bundledJsonLoaded().includes('messageOverlayBaseline'), false, 'one per turn')
  queue.shift()?.()
  assert.equal(bundledJsonLoaded().includes('messageOverlayBaseline'), true)
  assert.equal(bundledJson('resistBaseline'), bundledJson('resistBaseline'), 'the same parsed object')
})

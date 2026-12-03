// data/bundledJson.ts - THE BIG CORPORA, READ ON FIRST USE (perf plan M2, 2026-12-03).
//
// They used to be `import x from './items.json'`, which electron-vite inlines as a
// `JSON.parse("…")` string literal inside out/main/index.js: 16 of that file's 17.8 MB. V8 keeps a
// script's whole source alive for the life of the process, so every launch paid for the text AND
// for the parsed objects, and paid for the parse during startup whether or not the session ever
// opened an item, a quest or a mob card. Now each one is a file beside the bundle
// (`out/main/data/<name>.json`, emitted by electron.vite.config.ts from `bundledJsonFiles.ts`),
// read and parsed the first time something asks for it, and kept from then on. Same bytes, same
// objects: only the moment and the place they come from changed.
//
// TWO PLACES TO LOOK, in this order. The built app finds `data/<name>.json` beside its bundle
// (`__dirname` is out/main there, inside the asar in a packaged build). Everything that runs the
// SOURCE (the node:test suite, tsx scripts) has `__dirname` = src/main/data and finds the
// committed file at its own path. Neither path is a guess at the other's layout.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BUNDLED_JSON_FILES, type BundledJsonName } from './bundledJsonFiles'

const parsed = new Map<BundledJsonName, unknown>()

/** Where this corpus is on disk for the code that is running. */
export function bundledJsonPath(name: BundledJsonName): string {
  const built = join(__dirname, 'data', `${name}.json`)
  if (existsSync(built)) return built
  return join(__dirname, BUNDLED_JSON_FILES[name])
}

/**
 * The parsed corpus, read on the first call and shared by every caller after it. Callers cast to
 * their own shape exactly as they cast the old default import; nothing may mutate the result.
 */
export function bundledJson(name: BundledJsonName): unknown {
  if (parsed.has(name)) return parsed.get(name)
  const value: unknown = JSON.parse(readFileSync(bundledJsonPath(name), 'utf8'))
  parsed.set(name, value)
  return value
}

/** Which corpora this process has parsed so far (the perf HUD and tests read it). */
export function bundledJsonLoaded(): BundledJsonName[] {
  return [...parsed.keys()]
}

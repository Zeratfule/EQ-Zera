// data/bundledJsonFiles.ts - THE CORPORA MAIN READS FROM FILES rather than from its own script
// (perf plan M2, 2026-12-03). Pure and import-free: `electron.vite.config.ts` calls
// `bundledJsonEmits` to emit each file beside the main bundle, `bundledJson.ts` reads this list to
// find them again, and `tests/bundledJson.test.mts` proves the two agree.
//
// Each path is relative to `src/main/data/` (where `bundledJson.ts` lives); the emitted copy is
// `out/main/data/<name>.json`, which electron-builder ships inside the asar with the rest of `out/`.

export const BUNDLED_JSON_FILES = {
  items: 'items.json',
  itemModels: 'itemModels.json',
  resistBaseline: 'resistBaseline.json',
  messageOverlayBaseline: 'messageOverlay.baseline.json',
  mobs: '../../renderer/src/data/eqlegends/mobs.json',
  quests: '../../renderer/src/data/eqlegends/quests.json'
} as const

export type BundledJsonName = keyof typeof BUNDLED_JSON_FILES

/** The emitted file's name inside the main build's output directory. */
export function bundledJsonFileName(name: BundledJsonName): string {
  return `data/${name}.json`
}

/**
 * Every file the build emits: one per entry, re-serialized compact (same data, no whitespace).
 * `read` takes a path relative to `src/main/data/` and answers its text; a missing or malformed
 * source throws, which fails the build rather than shipping an app with a hole in it.
 */
export function bundledJsonEmits(read: (relPath: string) => string): { fileName: string; source: string }[] {
  return (Object.keys(BUNDLED_JSON_FILES) as BundledJsonName[]).map((name) => ({
    fileName: bundledJsonFileName(name),
    source: JSON.stringify(JSON.parse(read(BUNDLED_JSON_FILES[name])))
  }))
}

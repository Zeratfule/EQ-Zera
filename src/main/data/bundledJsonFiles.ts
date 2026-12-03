// data/bundledJsonFiles.ts - THE CORPORA MAIN READS FROM FILES rather than from its own script
// (perf plan M2, 2026-12-03). Pure and import-free: `electron.vite.config.ts` reads this list to
// emit each file beside the main bundle, and `bundledJson.ts` reads it to find them again.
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

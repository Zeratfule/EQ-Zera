// storeMapPack.ts — the persisted half of the in-game map pack: whether the player accepted the
// use-at-your-own-risk notice (shared/gameModsDisclaimer.ts MAP_PACK_DISCLAIMER) and which kinds of
// label they want. Through the `settingsStore` door like storeLuclin.ts, read and written through
// `mergeMapPackPrefs`. What is installed is not a setting: it is the manifest in <userData>\map-pack.

import { settingsStore } from './store'
import { mergeMapPackPrefs, type MapPackPrefs } from '../shared/mapPack'

export function getMapPackPrefs(): MapPackPrefs {
  return mergeMapPackPrefs(settingsStore.get('mapPack'))
}

/** Merge-patch the prefs; returns what was stored. The patch is `unknown` (it arrives over IPC). */
export function setMapPackPrefs(patch: unknown): MapPackPrefs {
  const next = mergeMapPackPrefs(patch, getMapPackPrefs())
  settingsStore.set('mapPack', next)
  return next
}

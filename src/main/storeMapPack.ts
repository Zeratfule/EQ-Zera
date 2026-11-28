// storeMapPack.ts — the persisted half of the Brewall map pack (src/main/mapPack): whether the
// player accepted the use-at-your-own-risk notice (shared/gameModsDisclaimer.ts MAP_PACK_DISCLAIMER).
// One boolean through the `settingsStore` door, like storeUiSkin.ts; an absent or malformed value
// reads as "not yet". What is installed is not a setting: it is the manifest in <userData>\map-pack.

import { settingsStore } from './store'

export function getMapPackAccepted(): boolean {
  return settingsStore.get('mapPackAccepted') === true
}

export function setMapPackAccepted(): void {
  settingsStore.set('mapPackAccepted', true)
}

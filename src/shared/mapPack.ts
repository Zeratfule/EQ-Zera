// ============================================================================
// mapPack - the shapes behind "In-game map labels" (the injectable map pack).
// ============================================================================
//
// EQ Zera writes one LABEL LAYER per zone into the game's own map folder, so the notable named
// mobs, quest NPCs and quest ground spawns the app already knows about show up in the GAME's map
// window. The labels are chosen by ./mapPackLabels.ts, laid out by ./mapPackLayout.ts (both pure)
// and written by src/main/mapPack (files).
//
// WHERE, AND WHY LAYER 3 (measured 2026-11-28, docs/plans/map-viewer.md section 9 correction):
//   * the client's map window draws the base map plus each of layers 1, 2 and 3 under its own
//     "Visible" checkbox (uifiles/default/EQUI_MapViewWnd.xml: MVW_Layer0..3Button are
//     Style_Checkbox, while the "Active" row is one RadioGroup that only picks the layer the map
//     editor writes to). So `<zone>_3.txt` is drawn TOGETHER with the shipped `_1` labels;
//   * the install ships no `_3` with content: of 1,719 map files only three `_3` exist and all
//     three are ZERO BYTES (files the in-game map editor leaves behind). So layer 3 is free, and
//     writing it never overwrites a map the game ships or the patcher restores.
//
// No path crosses IPC: the renderer is told a state and counts, never a folder.

/** The map layer the pack is written to: `<zone>_3.txt`. */
export const MAP_PACK_LAYER = 3

/** The four kinds of label the player can switch on and off. */
export type MapPackCategory =
  /** A named mob whose wiki page lists loot. */
  | 'loot'
  /** A named mob the wiki gives a spawn chance below 100% at a point: a rare / placeholder spawn. */
  | 'rare'
  /** A quest giver or quest NPC (including a named mob a quest names). */
  | 'quest'
  /** A quest ground spawn or object. */
  | 'ground'

export const MAP_PACK_CATEGORIES: readonly MapPackCategory[] = ['loot', 'rare', 'quest', 'ground']

export type MapPackCategories = Record<MapPackCategory, boolean>

export const DEFAULT_MAP_PACK_CATEGORIES: MapPackCategories = { loot: true, rare: true, quest: true, ground: true }

/** The stored preference. */
export interface MapPackPrefs {
  /** Has the player accepted MAP_PACK_DISCLAIMER (shared/gameModsDisclaimer.ts)? Asked once. */
  accepted: boolean
  /** Which kinds of label an install writes. All on by default; nothing is written until Install. */
  categories: MapPackCategories
}

export const DEFAULT_MAP_PACK_PREFS: MapPackPrefs = { accepted: false, categories: { ...DEFAULT_MAP_PACK_CATEGORIES } }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * The prefs, defaulted field by field. `fallback` is the default when reading the store and the
 * current value when applying a patch, so a patch that names no field keeps every field.
 */
export function mergeMapPackPrefs(value: unknown, fallback: MapPackPrefs = DEFAULT_MAP_PACK_PREFS): MapPackPrefs {
  const v = isRecord(value) ? value : {}
  const c = isRecord(v.categories) ? v.categories : {}
  const categories = { ...fallback.categories }
  for (const k of MAP_PACK_CATEGORIES) {
    const x = c[k]
    if (typeof x === 'boolean') categories[k] = x
  }
  return { accepted: typeof v.accepted === 'boolean' ? v.accepted : fallback.accepted, categories }
}

/** What the card says about where things stand. */
export type MapPackState =
  /** No `maps` folder under the EverQuest folder: wrong folder, or the game is not installed. */
  | 'no-game'
  /** Nothing of ours is in the maps folder. */
  | 'not-installed'
  /** Every file we wrote is there, unchanged, and matches what an install would write now. */
  | 'installed'
  /** Some files we wrote were removed or changed since (a game patch, or the in-game editor). */
  | 'needs-reapply'
  /** Everything we wrote is intact, but the data or the chosen kinds now make different labels. */
  | 'outdated'
  /** EQ Zera's record of what it wrote could not be read in full; nothing is touched until it is. */
  | 'manifest-problem'

/** How many labels, across how many zones. */
export interface MapPackCounts {
  /** Zones that get a file with the chosen kinds. */
  zones: number
  /** Labels written with the chosen kinds (after names at one spot are merged into one label). */
  labels: number
  /** Per kind, what the data can place on these maps - whether or not the kind is switched on. */
  byCategory: Record<MapPackCategory, number>
  /** Areas and camps. The app's data names none with coordinates today, so this is 0. */
  areas: number
  /** Dropped because the shipped map already labels the same thing at about the same spot. */
  alreadyOnMap: number
  /** Dropped because the stated point is outside the zone's own map. */
  offMap: number
}

export function emptyMapPackCounts(): MapPackCounts {
  return { zones: 0, labels: 0, byCategory: { loot: 0, rare: 0, quest: 0, ground: 0 }, areas: 0, alreadyOnMap: 0, offMap: 0 }
}

/** Everything the card needs. */
export interface MapPackView {
  state: MapPackState
  /** The player accepted the use-at-your-own-risk notice (once, remembered). */
  accepted: boolean
  categories: MapPackCategories
  /** Is an EverQuest client running? Install and Remove wait until it is closed. */
  eqRunning: boolean
  /** What an install would write right now, with the chosen kinds. */
  planned: MapPackCounts
  /** When the pack was last written, ISO; absent when not installed. */
  installedAt?: string
  /** How many files of ours are in the maps folder (per the manifest). */
  installedFiles: number
  /** Files we wrote that are gone now. */
  missingFiles: number
  /** Files we wrote that something else changed since (left alone on Remove). */
  changedFiles: number
  /** Zones skipped because their `_3.txt` already holds somebody else's labels. */
  skippedZones: string[]
  /** Why state is 'manifest-problem', in a sentence. */
  problem?: string
}

export type MapPackRefusal =
  | 'not-accepted'
  | 'running'
  /** The running check itself failed (no permission to look): refused rather than guessed. */
  | 'cannot-check'
  | 'no-game'
  | 'write-failed'
  | 'busy'
  | 'manifest-problem'

export type MapPackResult =
  | { ok: true; view: MapPackView; message: string }
  | { ok: false; reason: MapPackRefusal; view: MapPackView; message: string }

// ============================================================================
// mapPack - Brewall's map pack, downloaded into the game (Preferences -> Game -> "Map pack").
// ============================================================================
//
// One click puts the newest Brewall map set from his own site (eqmaps.info) into
// `<EQ folder>\maps\Brewall`, the named map set the game's map window offers in its folder list
// (top left). Brewall publishes no licence, so EQ Zera never bundles or re-hosts his files: it
// DOWNLOADS them at the player's request from the author's site, and credits him on the card.
//
// WHY A SUBFOLDER (measured 2026-11-28, docs/plans/map-viewer.md section 9 note): Brewall's own
// install steps say "Create a new folder called Brewall under Everquest's map folder" and warn that
// the game rewrites default maps at start. On the owner's install, which had the 2024-01-09 set
// copied into the main maps folder, 216 of its 1,707 files now hold the game's own bytes again.
//
// The pure helpers here (release parsing, newest pick) are what main runs and the tests pin.

/** The folder under `<EQ folder>\maps`, spelled as Brewall's install steps spell it. */
export const BREWALL_FOLDER = 'Brewall'

/** The author's page for the map files; the card's credit link (security.ts allowlists it). */
export const BREWALL_PAGE_URL = 'https://www.eqmaps.info/eq-map-files/'

export const BREWALL_CREDIT = 'Maps by Brewall - eqmaps.info'

/** The one step the app cannot do for the player: the game keeps no setting a file edit could set. */
export const MAP_PACK_HOW_TO = "In game, open the map, choose 'Brewall' from the folder list at the top left."

/** One release of the full Brewall set, as the site's media index lists it. */
export interface MapPackRelease {
  /** `YYYYMMDD`, from the file name (`brewall-20240109.zip`). Orders releases. */
  version: string
  /** `YYYY-MM-DD`, for people. */
  date: string
  fileName: string
  /** Size the index states, in bytes; null when it states none. */
  size: number | null
}

/** A release plus where to fetch it. Main-side: the URL never needs to reach the renderer. */
export interface MapPackSource extends MapPackRelease {
  url: string
}

/** The full-set zip name. Brewall also posts expansion-only add-ons (`ToB-20241126.zip`): not these. */
const RELEASE_NAME = /^brewall-(\d{4})(\d{2})(\d{2})\.zip$/i

/** `brewall-20240109.zip` -> its release; null for any other name or an impossible date. */
export function parseReleaseName(fileName: string): MapPackRelease | null {
  const m = RELEASE_NAME.exec(fileName)
  if (!m) return null
  const [, y, mo, d] = m as unknown as [string, string, string, string]
  const date = `${y}-${mo}-${d}`
  const t = Date.parse(`${date}T00:00:00Z`)
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== date) return null
  return { version: `${y}${mo}${d}`, date, fileName, size: null }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The last path segment of a URL, or ''. */
function fileNameOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
  } catch {
    return ''
  }
}

/**
 * The newest full Brewall set in a WordPress media index (`/wp-json/wp/v2/media`), or null.
 * `allowUrl` decides which download URLs are acceptable (main pins the site's uploads folder).
 * Every row is untrusted: anything not shaped like a dated `brewall-YYYYMMDD.zip` is ignored.
 */
export function newestRelease(index: unknown, allowUrl: (url: string) => boolean): MapPackSource | null {
  if (!Array.isArray(index)) return null
  let best: MapPackSource | null = null
  for (const row of index as unknown[]) {
    if (!isRecord(row) || typeof row.source_url !== 'string' || !allowUrl(row.source_url)) continue
    const rel = parseReleaseName(fileNameOf(row.source_url))
    if (!rel) continue
    const size = typeof row.filesize === 'number' && Number.isFinite(row.filesize) && row.filesize > 0 ? row.filesize : null
    if (best === null || rel.version > best.version) best = { ...rel, size, url: row.source_url }
  }
  return best
}

/** What the card says about where things stand. */
export type MapPackState =
  /** No `maps` folder under the EverQuest folder. */
  | 'no-game'
  | 'not-installed'
  | 'installed'
  /** `maps\Brewall` exists and EQ Zera did not put it there (a copy installed by hand). */
  | 'folder-taken'
  /** EQ Zera's record of what it wrote could not be used; nothing is touched until it can. */
  | 'manifest-problem'
  /** An install or update stopped part-way; it is finished or undone once the game is closed. */
  | 'interrupted'

export interface MapPackInstalled {
  version: string
  date: string
  /** Files EQ Zera wrote. */
  files: number
  installedAt: string
  /** Files EQ Zera wrote that are gone now. */
  missing: number
  /** Files EQ Zera wrote that were changed since (by the in-game map editor, say). Kept on Remove. */
  changed: number
}

export interface MapPackView {
  state: MapPackState
  /** The player accepted the use-at-your-own-risk notice (once, remembered). */
  accepted: boolean
  /** Is EverQuest running (or could that not be checked)? Install, Update and Remove wait. */
  eqRunning: boolean
  /** An install, update or removal is running. */
  busy: boolean
  installed?: MapPackInstalled
  /** The newest release, once checked this session. */
  latest?: MapPackRelease
  /** Why the last check failed, in a sentence. */
  checkError?: string
  /** A newer release than the installed one is known. */
  updateAvailable: boolean
  /** Extra detail for 'manifest-problem' / 'folder-taken'. */
  problem?: string
}

export type MapPackRefusal =
  | 'not-accepted'
  | 'running'
  | 'cannot-check'
  | 'no-game'
  | 'busy'
  | 'folder-taken'
  | 'manifest-problem'
  | 'network'
  | 'bad-pack'
  | 'write-failed'

export interface MapPackResult {
  ok: boolean
  message: string
  view: MapPackView
}

export type MapPackPhase = 'checking' | 'downloading' | 'verifying' | 'installing' | 'removing'

/** Progress pushed to the asking window. `total` 0 means "unknown" (an indeterminate bar). */
export interface MapPackProgress {
  phase: MapPackPhase
  done: number
  total: number
}

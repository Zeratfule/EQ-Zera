// mobLogNames.ts: the committed table of catalog mobs whose LOG name is not their catalog name.
//
// The wiki's `|name` field is the in-game name for nearly every page, which is why the kills join
// (shared/kills.killsFor) and the respawn floor (shared/respawnWiki.respawnKey) key on it. A
// handful of pages write the name with a trailing parenthetical, and for all but one of them the
// parenthetical is a wiki DISAMBIGUATOR the game never prints (`Kaiaren (Mad)`, `a kobold
// (Warrens)`), so `mobKey` rightly keeps word parentheticals and respawnKey drops them only when
// the page title agrees.
//
// `The Ghoul Lord` is the exception that broke both rules: its `|name` reads `the ghoul lord
// (Hoptor Thaggelum)` and the bracket holds the REAL in-game name. The log prints
//   [Sat Sep 05 00:16:37 2026] You have slain Hoptor Thaggelum!
//   [Thu Aug 27 00:57:08 2026] Hoptor Thaggelum has been slain by <name>!
// so the engine files the kill under `hoptor thaggelum`, the Mobs tab looked it up under
// `the ghoul lord (hoptor thaggelum)`, and the row read 0 kills while Loot credited his drops.
// The respawn floor keyed `the ghoul lord`, which no death line prints either.
//
// WHY A TABLE IN src/shared AND NOT A HAND EDIT TO mobs.json / respawns.json: both files are
// generated (scripts/scrape-mobs.ts, scripts/scrape-respawns.ts) and a re-scrape rewrites them.
// This file is source, so a re-scrape cannot touch it. It is applied at the two joins:
//   * killsFor() folds a catalog spelling to its log name at LOOKUP time (renderer and main), so
//     mobs.json needs no new field and the catalog's display name stays searchable as-is;
//   * respawnKey() returns the log name, and scrape-respawns.ts (full run AND `--reparse`) keys
//     through respawnKey, so a regenerated respawns.json keeps `hoptor thaggelum`.
// tests/mobLogNames.test.mts guards that every row still names a real catalog page and name, so
// a re-scrape that renames the page fails loudly instead of silently re-breaking the join.

import { mobKey } from './mobKey'

export interface MobLogNameOverride {
  /** wiki page title, the stable identity of the catalog row */
  page: string
  /** the catalog row's `name` exactly as mobs.json writes it */
  name: string
  /** the name the game's log prints for this mob */
  logName: string
}

/** Add a row ONLY when the log is measured to print a name the catalog's `name` does not. */
export const MOB_LOG_NAMES: readonly MobLogNameOverride[] = [
  { page: 'The Ghoul Lord', name: 'the ghoul lord (Hoptor Thaggelum)', logName: 'Hoptor Thaggelum' }
]

const BY_PAGE = new Map(MOB_LOG_NAMES.map((o) => [o.page.trim().toLowerCase(), o.logName]))
const BY_NAME_KEY = new Map(MOB_LOG_NAMES.map((o) => [mobKey(o.name), o.logName]))

/** The log's spelling for a catalog page, or undefined when the page needs no override. */
export function logNameForPage(page: string): string | undefined {
  return BY_PAGE.get(page.trim().toLowerCase())
}

/**
 * The name a kill or death line carries for `name`: the override's log name when `name` is an
 * overridden catalog spelling, otherwise `name` unchanged. Any other spelling passes through, so
 * this is safe to apply to log names, con names and catalog names alike.
 */
export function logNameFor(name: string): string {
  return BY_NAME_KEY.get(mobKey(name)) ?? name
}

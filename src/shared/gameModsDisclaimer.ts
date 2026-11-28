// gameModsDisclaimer - the one warning every feature that changes a game file shows (owner
// ruling). One constant so the Luclin models card, its first-use confirm, and any later game-file
// feature (UI skins) say exactly the same sentence. Copy: no em dashes.

export const GAME_FILE_DISCLAIMER_TITLE = 'Use at your own risk'

export const GAME_FILE_DISCLAIMER =
  'Use at your own risk. This changes a game file (GlobalLoad.txt) in a way Daybreak does not officially support. ' +
  'EQ Zera and its developer are not responsible for any bans, account actions, corrective actions or other consequences that may result.'

/**
 * The same warning for the Brewall map pack (shared/mapPack.ts): same title, same liability
 * sentence, naming the folder it adds instead of GlobalLoad.txt.
 */
export const MAP_PACK_DISCLAIMER =
  "Use at your own risk. This downloads Brewall's map pack from eqmaps.info and adds it to your game's maps folder (maps\\Brewall) in a way Daybreak does not officially support. " +
  'EQ Zera and its developer are not responsible for any bans, account actions, corrective actions or other consequences that may result.'

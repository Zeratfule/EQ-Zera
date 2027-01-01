// SPELLS THE GAME RENAMED (December 2026 client patch).
//
// A log is a diary: lines written before the patch keep the old name forever, lines written after
// carry the new one, and one character's log holds both. Every lookup in the app and the engine is
// made on a lowercased, rank-stripped key, so the two names are joined THERE, once, and nothing
// downstream has to know a rename happened.
//
// TWO RULES, and both only ever touch the key, never a name anybody reads:
//   1. The backtick and the curly quote are the apostrophe. The patch moved about twenty spells
//      (`Tunare`s Request`) from one to the other and the wiki still spells them the old way.
//   2. `spellRenames.json`: old key to current key. Hand-written, one row per spell, each one a
//      wiki redirect between the two pages.
//
// The engine reads the SAME json file (engine/crates/eqlog/src/names.rs `current_spell_key`).
import renames from './spellRenames.json'

const RENAMED: ReadonlyMap<string, string> = new Map(Object.entries(renames))

/** A lowercased, rank-stripped spell key, under the name the game uses today. */
export function currentSpellKey(key: string): string {
  const plain = key.replace(/[`’]/g, "'")
  return RENAMED.get(plain) ?? plain
}

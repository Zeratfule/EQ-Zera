// items/itemRowText.ts — the words one Items-tab row says: what it is, its key numbers, where it
// comes from. Pure (relative value imports), so the unit suite reads it without a DOM.

import { ITEM_CATEGORY_LABEL, SLOT_LABEL, type ItemBrowseRow } from '../../../../shared/itemBrowse'
import { WEAPON_PICK_LABEL } from '../../../../shared/planner/weaponType'

/** "Weapon · 1H Slashing · Primary / Secondary", "Container · Capacity: 8 Size Capacity: LARGE". */
export function itemTypeText(row: ItemBrowseRow): string {
  const parts: string[] = [ITEM_CATEGORY_LABEL[row.category]]
  if (row.weapon !== undefined) parts.push(WEAPON_PICK_LABEL[row.weapon])
  if (row.slots.length > 0) parts.push(row.slots.map((s) => SLOT_LABEL[s]).join(' / '))
  if (row.note !== undefined) parts.push(row.note)
  return parts.join(' · ')
}

/** The numbers worth a glance: damage/delay for a weapon, then AC, HP and mana. At most three. */
export function itemStatsText(row: ItemBrowseRow): string {
  const parts: string[] = []
  if (row.dmg !== undefined && row.delay !== undefined) parts.push(`${String(row.dmg)}/${String(row.delay)} dmg/dly`)
  else if (row.dmg !== undefined) parts.push(`${String(row.dmg)} dmg`)
  if (row.ac !== undefined) parts.push(`AC ${String(row.ac)}`)
  if (row.hp !== undefined) parts.push(`HP ${String(row.hp)}`)
  if (row.mana !== undefined) parts.push(`Mana ${String(row.mana)}`)
  return parts.slice(0, 3).join(' · ')
}

/** "Drops from a gnoll (Blackburrow), … +4 more", or how it is made, or '' when the page says neither. */
export function itemSourceText(row: ItemBrowseRow): string {
  if (row.sources.length > 0) {
    const named = row.sources.map((s) => (s.zone === undefined ? s.mob : `${s.mob} (${s.zone})`)).join(', ')
    const more = row.sourceCount - row.sources.length
    return `Drops from ${named}${more > 0 ? ` +${String(more)} more` : ''}`
  }
  if (row.crafted !== undefined) return `Crafted: ${row.crafted.join(', ')}`
  return ''
}

// levelingGuide/roles.ts — WHAT A CLASS TRIO BRINGS TO A CAMP, in one table.
//
// EQ Legends runs up to three classes at once, so "can this character hold a camp" is a question
// about the TRIO, not one class. The guide asks it in five roles plus one utility, and this file is
// the only place a class is mapped to any of them. Every ranking rule in `rank.ts` reads the
// coverage this file computes; nothing else in the tree spells a class->role fact.
//
// The table is COMMUNITY GAME KNOWLEDGE, not a measurement: it is the classic EverQuest class kit
// as EQ Legends players describe it (the 2026-11-29 leveling research), kept coarse on purpose.
// "Weak" exists for exactly the cases players call out by name: a paladin heals, but nobody levels
// a trio on paladin heals alone; an enchanter, shaman or druid has a pet, but not one that tanks.
//
// Pure and dependency-free apart from the class codes (a type import), so the node tests import it.

import type { ClassAbbr } from '../classCombo'

/** The five camp roles the guide checks, plus water breathing (Kedge Keep is unusable without it). */
export type Role = 'tank' | 'healer' | 'pet' | 'cc' | 'ae' | 'breathing'

/** How well the trio covers a role. `weak` covers it badly enough to warn about. */
export type RoleStrength = 'full' | 'weak' | 'none'

/**
 * THE CLASS -> ROLE TABLE. One row per class, listing only the roles that class brings.
 *
 *   tank      WAR / PAL / SHD hold aggro themselves. MAG / NEC / BST tank through their pet, which
 *             since 2026-10-13 reaches the player's own level (patch notes) - so a pet class counts
 *             as a full tank for leveling, and the trio read says "pet tank" so it is not mistaken
 *             for plate armor.
 *   healer    CLR / DRU / SHM. PAL is a WEAK healer: it can patch, it cannot carry a group.
 *   pet       MAG / NEC / BST have a real pet. ENC / SHM / SHD have a minor one (WEAK); a druid
 *             has none worth counting.
 *   cc        ENC / BRD: mez and charm, the camps that "need CC" (Plane of Fear, crowded rooms).
 *   ae        WIZ / MAG / ENC / BRD: area damage that pays off on dense indoor pulls.
 *   breathing SHM / ENC / BRD carry a water breathing spell or song (Enduring Breath and the bard
 *             song). Anyone can bring an item instead, which is why the warning says so.
 */
export const CLASS_ROLES: Readonly<Record<ClassAbbr, Partial<Record<Role, RoleStrength>>>> = {
  WAR: { tank: 'full' },
  PAL: { tank: 'full', healer: 'weak' },
  SHD: { tank: 'full', pet: 'weak' },
  CLR: { healer: 'full' },
  DRU: { healer: 'full' },
  SHM: { healer: 'full', pet: 'weak', breathing: 'full' },
  MAG: { tank: 'full', pet: 'full', ae: 'full' },
  NEC: { tank: 'full', pet: 'full' },
  BST: { tank: 'full', pet: 'full' },
  ENC: { pet: 'weak', cc: 'full', ae: 'full', breathing: 'full' },
  BRD: { cc: 'full', ae: 'full', breathing: 'full' },
  WIZ: { ae: 'full' },
  MNK: {},
  ROG: {},
  RNG: {},
  BER: {}
}

/** Classes whose tank role IS their pet - the trio read words these as "pet tank". */
export const PET_TANKS: readonly ClassAbbr[] = ['MAG', 'NEC', 'BST']

/** Classes that fight in melee range - what a "melee-friendly" camp rewards. */
export const MELEE_CLASSES: readonly ClassAbbr[] = ['WAR', 'PAL', 'SHD', 'MNK', 'ROG', 'RNG', 'BER', 'BST', 'BRD']

/** Classes whose main damage is fire nukes - what a fire-resistant camp punishes. */
export const FIRE_NUKERS: readonly ClassAbbr[] = ['WIZ', 'MAG', 'DRU']

export const ROLES: readonly Role[] = ['tank', 'healer', 'pet', 'cc', 'ae', 'breathing']

/** A trio slot: a class, or null for a slot nobody has stated. */
export type TrioSlot = ClassAbbr | null

export interface RoleCoverage {
  /** the strongest strength any known class brings, per role */
  roles: Record<Role, RoleStrength>
  /** true when the ONLY tank in the trio is a pet */
  petTankOnly: boolean
  /** the known classes, slot order, deduped */
  classes: ClassAbbr[]
  /** how many slots are unknown - a missing role might be hiding in one of them */
  unknownSlots: number
  melee: boolean
  fireNuker: boolean
}

const RANK: Record<RoleStrength, number> = { none: 0, weak: 1, full: 2 }

function stronger(a: RoleStrength, b: RoleStrength | undefined): RoleStrength {
  return b !== undefined && RANK[b] > RANK[a] ? b : a
}

/** What the trio brings, role by role. Unknown slots add nothing and are counted. */
export function roleCoverage(trio: readonly TrioSlot[]): RoleCoverage {
  const classes: ClassAbbr[] = []
  let unknownSlots = 0
  for (const slot of trio) {
    if (slot === null) unknownSlots++
    else if (!classes.includes(slot)) classes.push(slot)
  }
  const roles: Record<Role, RoleStrength> = { tank: 'none', healer: 'none', pet: 'none', cc: 'none', ae: 'none', breathing: 'none' }
  for (const c of classes) {
    for (const role of ROLES) roles[role] = stronger(roles[role], CLASS_ROLES[c][role])
  }
  const tanks = classes.filter((c) => CLASS_ROLES[c].tank !== undefined)
  return {
    roles,
    petTankOnly: tanks.length > 0 && tanks.every((c) => PET_TANKS.includes(c)),
    classes,
    unknownSlots,
    melee: classes.some((c) => MELEE_CLASSES.includes(c)),
    fireNuker: classes.some((c) => FIRE_NUKERS.includes(c))
  }
}

/** Has the role at all (weak counts). */
export function hasRole(cov: RoleCoverage, role: Role): boolean {
  return cov.roles[role] !== 'none'
}

/** "tank (pet), healer, AE" - the roles a trio covers, for the trio read line. */
export function coverageText(cov: RoleCoverage): string {
  const words: string[] = []
  if (hasRole(cov, 'tank')) words.push(cov.petTankOnly ? 'pet tank' : 'tank')
  if (hasRole(cov, 'healer')) words.push(cov.roles.healer === 'weak' ? 'light healer' : 'healer')
  if (cov.roles.pet === 'full' && !cov.petTankOnly) words.push('pet')
  if (hasRole(cov, 'cc')) words.push('CC')
  if (hasRole(cov, 'ae')) words.push('AE')
  if (hasRole(cov, 'breathing')) words.push('water breathing')
  return words.length > 0 ? words.join(', ') : 'no tank, healer, pet, CC or AE'
}

/** "1 class slot unknown" / "2 class slots unknown". */
export function unknownSlotsText(n: number): string {
  return `${String(n)} class ${n === 1 ? 'slot' : 'slots'} unknown`
}

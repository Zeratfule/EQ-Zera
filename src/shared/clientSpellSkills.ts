// clientSpellSkills.ts — EverQuest skill ids, as the client's spell file references them in the
// limit column of skill effects (SPA 185, 220, 227, ...). The numbering is the game's (EQEmu
// `skills.h` SkillType). An id past the table reads `skill #N`, never a guessed name.

const SKILLS: readonly string[] = [
  '1H Blunt', '1H Slashing', '2H Blunt', '2H Slashing', 'Abjuration', 'Alteration', 'Apply Poison',
  'Archery', 'Backstab', 'Bind Wound', 'Bash', 'Block', 'Brass Instruments', 'Channeling',
  'Conjuration', 'Defense', 'Disarm', 'Disarm Traps', 'Divination', 'Dodge', 'Double Attack',
  'Dragon Punch', 'Dual Wield', 'Eagle Strike', 'Evocation', 'Feign Death', 'Flying Kick', 'Forage',
  'Hand to Hand', 'Hide', 'Kick', 'Meditate', 'Mend', 'Offense', 'Parry', 'Pick Lock', '1H Piercing',
  'Riposte', 'Round Kick', 'Safe Fall', 'Sense Heading', 'Singing', 'Sneak', 'Specialize Abjuration',
  'Specialize Alteration', 'Specialize Conjuration', 'Specialize Divination', 'Specialize Evocation',
  'Pick Pockets', 'Stringed Instruments', 'Swimming', 'Throwing', 'Tiger Claw', 'Tracking',
  'Wind Instruments', 'Fishing', 'Make Poison', 'Tinkering', 'Research', 'Alchemy', 'Baking',
  'Tailoring', 'Sense Traps', 'Blacksmithing', 'Fletching', 'Brewing', 'Alcohol Tolerance', 'Begging',
  'Jewelry Making', 'Pottery', 'Percussion Instruments', 'Intimidation', 'Berserking', 'Taunt', 'Frenzy', 'Remove Traps', 'Triple Attack', '2H Piercing'
]

export function skillName(id: number): string {
  return SKILLS[id] ?? `skill #${String(id)}`
}

// QUEST STEPS OUT OF THE COMMITTED WIKITEXT (EQ Zera, ROADMAP item 1, step 1).
//
// `quests.json` used to carry a quest's name, giver, zone, items and rewards but not what to DO —
// the quest-item pop-up needs the steps. They are extracted OFFLINE from the wikitext cache under
// scripts/sources/cache/quests/ by `extractSteps`, and these are that extractor's pins, run
// against committed pages verbatim, one per shape the wiki uses:
//
//   page-15127  "Quick List"           — bullet list with '''sub-quest''' titles and Note lines
//   page-15098  "Checklist"            — {{CheckboxList}} bullets
//   page-15165  Checklist + Short Walkthrough + Walkthrough — the most condensed one wins
//   page-15202  "High-level Checklist" — the heading VARIANT still counts as a checklist
//   page-15092  "Walkthrough" only     — hail/hand-in prose with `:NPC says` replies and facblocks
//   page-15860  no step heading at all — custom sections ("Obtaining the Orders", "The War")
//   page-60118  an ITEM page filed under Category:Quests — no headings, so no steps
//
// Run: `npm test`.

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { extractSteps, parseQuestPage } from '../scripts/sources/questPage'

const CACHE = join(import.meta.dirname, '..', 'scripts', 'sources', 'cache', 'quests')
const page = (id: number): string => readFileSync(join(CACHE, `page-${id}.wikitext`), 'utf8')
// Links, bold, templates, tags. `<[a-z]` and not `<\w`: "Trivial <157" is a smithing note, not a tag.
const NO_MARKUP = /\[\[|\]\]|'''|\{\{|\}\}|<[a-z]/i

test('Quick List: bullets become steps, item links become plain names, sub-quest titles survive as lines', () => {
  const steps = extractSteps(page(15127))
  assert.ok(steps.length >= 12, `expected the three-part list, got ${steps.length}`)
  assert.equal(steps[0], 'Initiate Symbol of Tunare')
  assert.equal(steps[1], '(Optional) Northern Felwithe: Give Yeolarn Bronzeleaf 4x Bone Chips')
  assert.ok(steps.some((s) => s.startsWith('Lesser Faydark: Kill A rancorous ghast')), 'a kill step')
  assert.ok(steps.some((s) => s.startsWith('Note: The hearts can be MQ')), 'a Note line is kept — it is advice')
  for (const s of steps) {
    assert.doesNotMatch(s, NO_MARKUP, `wiki markup left in: ${s}`)
    assert.doesNotMatch(s, /^\*/, `bullet left in: ${s}`)
  }
})

test('Checklist: the {{CheckboxList}} template vanishes and each item line is a step', () => {
  const steps = extractSteps(page(15098))
  assert.equal(steps.length, 4)
  assert.equal(steps[0], 'Rune of Clay (Top) - From Findlegrob in Rathe Mountains')
  assert.equal(steps[3], 'Rune of Clay (Bottom) - From A Goblin Headmaster in Ocean of Tears')
})

test('PRECEDENCE: a Checklist beats a Short Walkthrough beats a Walkthrough; sub-headings become lines', () => {
  const steps = extractSteps(page(15165))
  // The Bard epic as the wiki rewrote it in December 2026: a checklist per stage.
  assert.equal(steps[1], 'Stage 1: Page 24, Top Half')
  assert.ok(steps[2].startsWith('Tell Konia Swiftfoot in Western Plains of Karana'))
  assert.ok(!steps.some((s) => s.startsWith('The Quest starts in the Dreadlands')), 'the Short Walkthrough prose was not used')
  // A heading VARIANT still counts: "High-level Checklist" wins over that page's Short Walkthrough.
  const ragebringer = extractSteps(page(15202))
  assert.ok(ragebringer.length >= 5)
  assert.ok(!ragebringer.some((s) => s.startsWith('The quest starts out in the Qeynos Aqueducts')), 'checklist, not prose')
  // Synthetic: with no checklist the short one wins; with neither, "Walkthrough with Dialogue" counts.
  assert.deepEqual(extractSteps('== Walkthrough ==\nLong version\n== Short Walkthrough ==\n*Short version\n'), ['Short version'])
  assert.deepEqual(extractSteps('== Walkthrough with Dialogue ==\nHand him the [[Thing]].\n'), ['Hand him the Thing.'])
})

test('Walkthrough fallback: hails and hand-ins are steps; replies, faction lines and exp markers are not', () => {
  // Harvester Quest's own Walkthrough, read as the fallback it is when a page has no checklist: since
  // its `== Checklist =={{CheckboxList}}` heading is SEEN (the test below), the page's steps are
  // that checklist, so the checklist is cut away here to keep pinning the prose shape.
  const steps = extractSteps(page(15092).replace(/== Checklist ==[\s\S]*?(?=== Walkthrough ==)/, ''))
  assert.deepEqual(steps.slice(0, 3), ["You Say 'Hail Vurgo'", "You Say 'What harvester?'", 'Hand Vurgo the Shadowed Scythe'])
  assert.ok(steps.some((s) => s.startsWith('Hand Vurgo the Note from above, the Fungus Eye, the Shadowed Knife, and Fire Opal')))
  for (const s of steps) {
    assert.doesNotMatch(s, /^Vurgo says/, `NPC reply leaked: ${s}`)
    assert.doesNotMatch(s, /faction standing|You gain experience|Category:/i, `side-effect line leaked: ${s}`)
    assert.doesNotMatch(s, NO_MARKUP, `wiki markup left in: ${s}`)
  }
})

test('no step heading at all: every section that is not a reward/notes/related section, in order', () => {
  const steps = extractSteps(page(15860)) // 10th Coldain Ring Quest
  assert.equal(steps[0], 'Obtaining the Orders:')
  assert.ok(steps.length >= 8, `got ${steps.length}`)
  assert.ok(steps.includes('The War:'), 'custom sections become group lines')
  assert.ok(!steps.includes('Additional Rewards:'), 'a rewards section is never a step')
  for (const s of steps) assert.doesNotMatch(s, NO_MARKUP, `wiki markup left in: ${s}`)
})

test('an item page filed under Quests has no headings, so it has no steps (and no template debris)', () => {
  assert.deepEqual(extractSteps(page(60118)), []) // "A sealed letter"
  assert.deepEqual(extractSteps('== Reward ==\n{{:Some Sword}}\n'), [])
  assert.deepEqual(extractSteps('== Walkthrough ==\n=== Stage 1 ===\n'), [], 'a sub-heading with nothing under it')
})

test('A TEMPLATE ON THE HEADING LINE (`== Checklist =={{CheckboxList}}`) still makes a heading', () => {
  // Harvester Quest: unseen, its checklist read as the Reward section and four turn-ins became REWARDS.
  const harvester = parseQuestPage('Harvester Quest', page(15092), (t) => /Scythe|note|Fungus Eye|Knife|Fire Opal|Harvester/i.test(t))
  assert.deepEqual(harvester.rewards, ['Harvester'])
  for (const item of ['Shadowed Scythe', 'A note', 'Fungus Eye', 'Shadowed Knife', 'Fire Opal']) {
    assert.ok(harvester.requiredItems.includes(item), `${item} is needed, not a reward: ${JSON.stringify(harvester.requiredItems)}`)
  }
  assert.equal(harvester.steps[0], 'First turn-in')
  assert.ok(harvester.steps[1].startsWith('Shadowed Scythe (drops off a shadowed man)'))
  // Deeper headings too, and the checklist lines stay under their OWN piece, not the one above.
  const shadowbound = parseQuestPage('ShadowBound Armor Quests', page(15779), () => true)
  assert.ok(!shadowbound.rewards.includes('Scepter') || /Scepter/.test(page(15779).split('== ShadowBound Boots')[0]), JSON.stringify(shadowbound.rewards))
  const dreadscale = extractSteps(page(15181))
  assert.ok(dreadscale.includes('Dreadscale Helm:'), 'the helm is its own group line')
  assert.deepEqual(extractSteps('== Checklist =={{CheckboxList}}\n* one\n* two\n{{End}}\n== Walkthrough ==\nprose\n'), ['one', 'two'])
})

test('parseQuestPage carries the steps', () => {
  assert.ok(parseQuestPage('Vurgo', page(15092)).steps.length >= 4)
})

// The Nektropos-patch pages (2026-11, e.g. "Hate, Betrayal, and Trust") use LEVEL-1 headings,
// a "Summary" checklist and a "Starts In" label. All three used to read as nothing: no steps,
// no reward, no start zone. Inline rather than a cache page, so a re-scrape cannot move the pin.
const NEKTROPOS_SHAPE = [
  '{| class="questTopTable"',
  "! ''' Starts In: '''",
  '| [[Lake Nerius]]',
  '|-',
  "! ''' Quest Giver: '''",
  '| [[Retainer Ozval]]',
  '|}',
  '',
  '= Reward =',
  '<ul>',
  "<li>{{:Blood's Unity}}</li>",
  '</ul>',
  '',
  '= Summary =',
  '{{CheckboxList}}',
  '* Meet [[Retainer Ozval]] at the central huts.',
  '* Loot the [[Ancient Signet Ring of House Everling]] and return it.',
  '{{End}}',
  '',
  '= Walkthrough =',
  'You say, "Hail, Retainer Ozval"',
  ": Retainer Ozval says, 'Welcome.'",
  '',
  '= Notes =',
  '* Not a step.'
].join('\n')

test('level-1 headings: the Summary checklist is the steps, and the reward and start zone are read', () => {
  const q = parseQuestPage('Hate, Betrayal, and Trust', NEKTROPOS_SHAPE)
  assert.deepEqual(q.steps, [
    'Meet Retainer Ozval at the central huts.',
    'Loot the Ancient Signet Ring of House Everling and return it.'
  ])
  assert.deepEqual(q.rewards, ["Blood's Unity"])
  assert.equal(q.startZone, 'Lake Nerius')
  assert.equal(q.giver, 'Retainer Ozval')
})

test('a level-1 Walkthrough still counts when there is no Summary', () => {
  const steps = extractSteps('= Walkthrough =\nYou say, "Hail, Retainer Ozval"\n: Retainer Ozval says, \'Welcome.\'\n= Notes =\n* no\n')
  assert.deepEqual(steps, ['You say, "Hail, Retainer Ozval"'])
})

test('NESTED BULLETS (`:*` / `::*`) are sub-steps, not NPC dialogue; an indented reply still is', () => {
  // The Druid epic's checklist (page-15164) used to nest every turn-in one level down, and read as
  // dialogue the page kept only its six bold headline lines. Flat since December 2026; still whole.
  const druid = extractSteps(page(15164))
  assert.ok(druid.length >= 40, `druid epic steps: ${String(druid.length)}`)
  assert.ok(druid.includes('Say I will take action to Telin Darkforest in Burning Woods and receive the Worn Note'))
  assert.match(druid[druid.length - 1], /receive the Nature Walkers Scimitar/)
  assert.deepEqual(extractSteps('== Checklist ==\n* **Get it**\n:* Hand in the [[Thing]].\n::* Roots from Everfrost.\n').slice(1), [
    'Hand in the Thing.',
    'Roots from Everfrost.'
  ])
  assert.deepEqual(extractSteps("== Walkthrough ==\nHail [[Vurgo]].\n:Vurgo says, 'Go away.'\n:* Then hand him the [[Thing]].\n"), [
    'Hail Vurgo.',
    'Then hand him the Thing.'
  ])
})

test('A STAGED PAGE (one quest per top-level section, each with its own Checklist) reads every stage', () => {
  // Monk Shackle Quests (page-15184): eight shackles, one `== Shackle Quest No. N ==` each, the
  // Checklists nested under them. Only the first nested Checklist was read: 3 steps.
  const steps = extractSteps(page(15184))
  const stages = steps.filter((s) => /^Shackle Quest No\. \d/.test(s))
  assert.equal(stages.length, 8, stages.join(' | '))
  assert.ok(steps.length > 40, `steps: ${String(steps.length)}`)
  assert.ok(steps.includes('Obtain two Iksar Bandit Masks'), 'the Stone stage reads its "Checkbox" heading')
  assert.ok(steps.includes('Give all three hands to Master Niska to receive Shackle of Rock'))
  assert.ok(steps.includes('Left Hand with (Left Hand of Talon Southpaw)'), '{{Item Lore|...}} names which item')
  assert.ok(!steps.some((s) => s.startsWith('Reference Links')))
  // A page with a top-level step heading is NOT staged, even when a later section nests another one.
  assert.deepEqual(extractSteps('== Checklist ==\n* Step one\n== Part 2 ==\n=== Checklist ===\n* Step two\n'), ['Step one'])
  // ...and a staged page with no checklist anywhere keeps the old reading (every non-reward section).
  assert.deepEqual(extractSteps('== Part 1 ==\n* Step one\n== Part 2 ==\n* Step two\n'), ['Part 1:', 'Step one', 'Part 2:', 'Step two'])
})

test("BOLD LABEL BLOCKS: a '''Reward''' label holds rewards, not turn-ins; a '''Faction''' label is not a step", () => {
  // Patriarch Armor Quest (page-73642, Rulers of Kunark launch week): no Reward heading, each Part has
  // '''Collect''' / '''Reward''' / '''Faction''' blocks. The rewards read as turn-ins before.
  const items = new Set(['leech husk', "patriarch's bracer", 'spiderling silk', 'scarab carapace', "patriarch's cap", 'watcher signal torch'])
  const q = parseQuestPage('Patriarch Armor Quest', page(73642), (t) => items.has(t.toLowerCase()))
  assert.deepEqual(q.rewards, ["Patriarch's Bracer", "Patriarch's Cap"])
  assert.deepEqual(q.requiredItems, ['Leech Husk', 'Spiderling Silk', 'Scarab Carapace', 'Watcher Signal Torch'])
  assert.deepEqual(q.classes, ['Beastlord'])
  assert.equal(q.giver, 'Prime Patriarch Vuzx')
  assert.ok(!q.steps.includes('Faction'), q.steps.join(' | '))
  assert.ok(q.steps.includes('4x Leech Husks from swamp leeches in Cabilis Sewers or Swamp of No Hope.'))
  // A block ends at the next bold label or heading: the item after it is a turn-in again.
  const isItem = (t: string): boolean => t === 'A' || t === 'B' || t === 'C'
  const synthetic = parseQuestPage('X', "== Part 1 ==\n'''Reward:'''\n* [[A]]\n'''Collect'''\n* [[B]]\n== Part 2 ==\n* [[C]]\n", isItem)
  assert.deepEqual(synthetic.rewards, ['A'])
  assert.deepEqual(synthetic.requiredItems, ['B', 'C'])
})

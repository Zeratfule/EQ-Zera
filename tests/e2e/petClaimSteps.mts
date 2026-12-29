// CLAIMING A PET, the steps combat-dashboard.e2e.mts runs last.
//
// THE PET HELP CARD (2026-12-28): the button on the Combat tab opens the steps for claiming a pet,
// and they fit the screen. The overlay's hint sends people to this button by name.

import { join } from 'node:path'
import type { Page } from 'playwright-core'
import {
  ARTIFACTS,
  check,
  settle,
  settleCount,
  settleGone,
  settleStable,
  snapshot,
  type Snap,
  type SnapEntity
} from './appHarness.mjs'
import { PET_TOTAL } from './combatSteps.mjs'
import {
  PET_LEADER_BOUND_DAMAGE,
  PET_LEADER_LINES,
  PET_LEADER_NAME,
  PET_LEADER_UNBOUND_DAMAGE,
  PET_NAME,
  PET_RETIRED_DAMAGE,
  playPetLeaderAnswer,
  playWarders,
  WARDER_DAMAGE,
  WARDER_NAME
} from './gameplay.mjs'
import type { FixtureLog } from './logFixture.mjs'

const STEPS = '[data-testid="pet-claim-steps"]'

export async function stepPetHelp(page: Page): Promise<void> {
  await page.click('[data-testid="pet-help"]', { timeout: 15_000 })
  if (!check('Pet help opens its steps', (await settleCount(page, STEPS)) === 1)) return
  const text = (await page.textContent(STEPS)) ?? ''
  check('…with the command, the button and the macro', /\/pet who leader/.test(text) && /Right-click/.test(text) && /New Macro/.test(text))
  check('…and what happens with two beastlord warders', /same name/.test(text))
  const box = await page.locator(STEPS).boundingBox()
  const height = await page.evaluate(() => window.innerHeight)
  check('…all of it on screen', !!box && box.y >= 0 && box.y + box.height <= height, JSON.stringify(box))
  await page.screenshot({ path: join(ARTIFACTS, 'pet-help.png') }).catch(() => undefined)
  await page.keyboard.press('Escape')
  check('…and Escape puts it away', await settleGone(page, STEPS, { timeoutMs: 8_000 }))
}

/** TWO WARDERS, ONE NAME (Discord, Kremmel 2026-12-29): never ordered, one killed mid-fight, and every
 *  swing still lands in one row. That the name is YOURS comes from the session, as below. */
export async function stepWardersShareARow(page: Page, log: FixtureLog): Promise<void> {
  playWarders(log)
  const total = (s: Snap): number => petRowFor(s, WARDER_NAME)?.total ?? 0
  const after = await settle(() => snapshot(page), (s) => total(s) === WARDER_DAMAGE, { timeoutMs: 20_000 })
  const rows = after.selected?.entities.filter((e) => e.name.startsWith(WARDER_NAME)) ?? []
  check(
    'warders count with no order given, and one dying does not lose the other',
    total(after) === WARDER_DAMAGE && rows.length === 1,
    `${String(total(after))} of ${String(WARDER_DAMAGE)} in ${String(rows.length)} row(s)`
  )
}

/** The pet rows are matched on the display name with the spawn-generation ` (N)` suffix off —
 *  `WorldModel.label()` appends one and it appears in no log line (world-model law 2). */
const petRowFor = (s: Snap, name: string): SnapEntity | undefined =>
  s.selected?.entities.find((e) => e.kind === 'pet' && e.name.replace(/\s+\(\d+\)$/, '') === name)

/**
 * THE OTHER CURE: `/pet who leader` (JOS-52) — runs straight after `stepPetNeverAsked` and
 * inherits its bound pet, because the point is the SUCCESSION as much as the bind.
 *
 * This is the only place the rule can be proved end to end. Its whole guard is that the leader
 * the pet names is the TAILED CHARACTER, and that name arrives from the session
 * (session.ts `resetWorldFor` → rulesets.ts `installCharacterName`), never from a constant. A
 * unit test installs it by hand; only a real launch proves the product does — and the harness
 * tails `eqlog_Primitive_freeport.txt`, so the answer has to name Primitive to work at all.
 */
export async function stepPetAnswersWhoLeads(page: Page, log: FixtureLog): Promise<void> {
  const asked = playPetLeaderAnswer(log)
  check('the harness asked the new pet who its leader is', asked === PET_LEADER_LINES, `${String(asked)} lines`)
  const after = await settle(() => snapshot(page), (s) => petRowFor(s, PET_LEADER_NAME) !== undefined, {
    timeoutMs: 20_000
  })
  const heir = petRowFor(after, PET_LEADER_NAME)
  if (!check('a pet that NAMES YOU ITS LEADER lands on the meter', !!heir, heir ? heir.name : 'no row')) return
  const heirTotal = PET_LEADER_UNBOUND_DAMAGE + PET_LEADER_BOUND_DAMAGE
  const whole = await settle(() => snapshot(page), (s) => petRowFor(s, PET_LEADER_NAME)?.total === heirTotal, {
    timeoutMs: 10_000
  })
  check(
    '…with the hit before the answer credited, exactly like the tell',
    petRowFor(whole, PET_LEADER_NAME)?.total === heirTotal,
    `${String(petRowFor(whole, PET_LEADER_NAME)?.total ?? 0)} of ${String(heirTotal)}`
  )
  // A REPLACED PET (JOS-54), through the whole product: two orders went by without the predecessor,
  // so its LATER swing is nobody's — while everything it earned while it was yours
  // stays exactly where it was. Settle first: an unchanged number is an absence, and an absence
  // is asserted by waiting for the reading to stop moving.
  const held = await settleStable(
    () => snapshot(page).then((s) => String(petRowFor(s, PET_NAME)?.total ?? -1)),
    { timeoutMs: 10_000 }
  )
  check(
    `the retired pet keeps its ${String(PET_TOTAL)} and earns nothing more once it stops answering`,
    held === String(PET_TOTAL),
    `${held} (the ${String(PET_RETIRED_DAMAGE)} it swung after the succession is not yours)`
  )
}

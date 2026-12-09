// THE RAID ROSTER IS "WHAT YOU CAN RAID TODAY" (Rulers of Kunark, 2026-12-09).
//
// bosses.json carries each target's `era`, read off its eqlwiki page by scripts/scrape-bosses.ts.
// The scraper already refuses a target from an era later than `CURRENT_ERA`, so today this filter
// drops nothing. It is the second half of the same rule, kept at the one place the dataset
// enters the renderer (data/index.ts): a hand edit, a merge, or a scrape run against a stale
// `CURRENT_ERA` must not be able to put a Velious dragon on the board as an open target before
// Velious ships. A target the roster cannot place in an era it knows is held back too, because
// "not provably released" is the honest reading of an era this build has never heard of.
//
// A row with NO era predates the field (every one of them was classic), so it reads as classic.
// Electron-free and alias-free so the node test runner can drive it directly.

import type { BossData, RaidTarget } from './types'
import { CURRENT_ERA, ERA_ORDER, eraRank, type Era } from './planner/era'

/** A roster row as the JSON import types it: `era` is any string until checked here. */
export type RawRaidTarget = Omit<RaidTarget, 'era'> & { era?: string }

/** The era a raw row claims, or `null` when it names one this build does not know. */
export function targetEra(t: RawRaidTarget): Era | null {
  if (t.era === undefined) return 'classic'
  return ERA_ORDER.find((e) => e === t.era) ?? null
}

/** The roster minus every target from an era later than `current` (or from no known era). */
export function releasedRoster(
  raw: { scrapedAt: string; targets: RawRaidTarget[] },
  current: Era = CURRENT_ERA
): BossData {
  const targets: RaidTarget[] = []
  for (const t of raw.targets) {
    const era = targetEra(t)
    if (era !== null && eraRank(era) <= eraRank(current)) targets.push({ ...t, era })
  }
  return { scrapedAt: raw.scrapedAt, targets }
}

// kunarkLaunch.ts - the one date Rulers of Kunark opens, and the clock test every surface that
// changes on that day shares (the Level Guide's note, the Travel tab's Kunark gate).
//
// The clock is always PASSED IN (`nowMs`), so each switch is testable on both sides of the date.
//
// THE GATE IS THE PLAYER'S LOCAL CALENDAR DAY until Daybreak announces an hour: "Kunark opens
// December 8" is a day, and a player in any time zone sees it open on their own Dec 8. When the
// launch TIME is announced, set KUNARK_LAUNCH_AT_MS to that instant (e.g. Date.UTC(2026, 11, 8,
// 15) for 10 am Eastern) and every surface switches at that moment instead. Nothing else changes.
//
// This module is PURE: no Node, no Electron, no renderer.

/** Rulers of Kunark lands on this date. */
export const KUNARK_DATE = '2026-12-08'

/**
 * The exact launch instant, once announced; null = open at the start of KUNARK_DATE, local time.
 * THE ONE KNOB for moving the gate from a day to an hour.
 */
export const KUNARK_LAUNCH_AT_MS = null as number | null

/** `YYYY-MM-DD` of an instant on the player's own calendar. */
export function localDay(nowMs: number): string {
  const d = new Date(nowMs)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** True from the launch on: the announced instant when there is one, else the local day. */
export function kunarkIsOut(nowMs: number): boolean {
  return KUNARK_LAUNCH_AT_MS !== null ? nowMs >= KUNARK_LAUNCH_AT_MS : localDay(nowMs) >= KUNARK_DATE
}

/**
 * The e2e harness's pinned clock: `EQ_E2E_NOW` (an ISO date or epoch ms), honoured ONLY when
 * `EQ_E2E=1`, so a real launch can never be talked into another date. Null = use the real clock.
 */
export function e2eNowFromEnv(env: Readonly<Record<string, string | undefined>>): number | null {
  if (env.EQ_E2E !== '1') return null
  const raw = env.EQ_E2E_NOW?.trim() ?? ''
  if (raw === '') return null
  const ms = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw)
  return Number.isFinite(ms) ? ms : null
}

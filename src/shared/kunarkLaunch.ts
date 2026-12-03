// kunarkLaunch.ts - the one date Rulers of Kunark opens, and the clock test every surface that
// changes on that day shares (the Level Guide's note, the Travel tab's Kunark gate).
//
// The clock is always PASSED IN (`nowMs`), so each switch is testable on both sides of the date.
// The day is the player's own local calendar day: "Kunark opens December 8" is a local day.
//
// This module is PURE: no Node, no Electron, no renderer.

/** Rulers of Kunark lands on this date. */
export const KUNARK_DATE = '2026-12-08'

/** `YYYY-MM-DD` of an instant on the player's own calendar. */
export function localDay(nowMs: number): string {
  const d = new Date(nowMs)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** True from the local day Kunark opens onward. */
export function kunarkIsOut(nowMs: number): boolean {
  return localDay(nowMs) >= KUNARK_DATE
}

// ============================================================================
// feedbackReadiness.ts - is the engine reading this person's log, on a bug report.
// ============================================================================
//
// The "Reading log... forever" reports came with no way to tell a fold that never went live from
// one that never attached. This block says which, at the moment the report was composed: the
// readiness answer every read is gated on, whether the engine went live, whether it is attached,
// how big it says the log is, and what the launch banner is showing.
//
// SAME BRIGHT LINE AS `feedbackPerfEngine.ts`: every field is a boolean, a whole number or a
// member of a closed set. No path, no log text, no engine message. Additive on `env`: an older
// server drops it, an older client omits it, and absent reads as null.
//
// Import-free on purpose: `feedback.ts` imports this, and the ingest Lambda bundles both.

/** `engineServeReadiness()`'s answers, `ok` for a yes. Restated by value. */
export const READINESS_REASONS = ['ok', 'noClient', 'notConnected', 'notAttached', 'notLive'] as const
export type FeedbackReadinessReason = (typeof READINESS_REASONS)[number]

/** The launch banner's phases (`EngineLaunchPhase`), restated by value. */
export const BANNER_PHASES = ['starting', 'folding', 'live', 'absent', 'failed'] as const
export type FeedbackBannerPhase = (typeof BANNER_PHASES)[number]

/** A terabyte in kilobytes: no log reaches it, and a forged block may not exceed it. */
export const MAX_READINESS_KB = 1_000_000_000

export interface FeedbackReadiness {
  reason: FeedbackReadinessReason
  /** The engine has said `live` on the log this app folded. */
  engineLive: boolean
  /** The engine is attached to the log this app folded. */
  attached: boolean
  /** The engine's last word on the log's size, whole kilobytes. Absent before it has said. */
  logKb?: number
  banner: FeedbackBannerPhase
}

export type ReadinessValidated<T> =
  | { ok: true; value: T }
  | { ok: false; error: 'invalid_payload'; message: string; field: string }

const bad = (field: string, message: string): ReadinessValidated<never> => ({
  ok: false,
  error: 'invalid_payload',
  message,
  field
})

function member<T extends string>(raw: unknown, set: readonly T[]): raw is T {
  return typeof raw === 'string' && (set as readonly string[]).includes(raw)
}

/** A readiness answer as a member of the closed set, or null for anything outside it. */
export function readinessReason(raw: string): FeedbackReadinessReason | null {
  return member(raw, READINESS_REASONS) ? raw : null
}

/** Bytes to whole kilobytes, or undefined when there is nothing true to say. */
export function readinessKb(bytes: number | null): number | undefined {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return undefined
  const kb = Math.floor(bytes / 1024)
  return kb <= MAX_READINESS_KB ? kb : undefined
}

/** An optional kilobyte count: the number, undefined when absent, false when malformed. */
function validKb(raw: unknown): number | undefined | false {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw)) return false
  return raw >= 0 && raw <= MAX_READINESS_KB ? raw : false
}

/** The block on an incoming report. Absent and null are the same answer. Rebuilt field by field. */
export function validateReadiness(raw: unknown): ReadinessValidated<FeedbackReadiness | null> {
  if (raw === null || raw === undefined) return { ok: true, value: null }
  if (typeof raw !== 'object' || Array.isArray(raw)) return bad('env.readiness', 'env.readiness must be an object.')
  const r = raw as Record<string, unknown>
  if (!member(r.reason, READINESS_REASONS)) return bad('env.readiness.reason', 'env.readiness.reason is not a known reason.')
  for (const key of ['engineLive', 'attached'] as const) {
    if (typeof r[key] !== 'boolean') return bad(`env.readiness.${key}`, `env.readiness.${key} must be a boolean.`)
  }
  if (!member(r.banner, BANNER_PHASES)) return bad('env.readiness.banner', 'env.readiness.banner is not a known phase.')
  const logKb = validKb(r.logKb)
  if (logKb === false) {
    return bad('env.readiness.logKb', `env.readiness.logKb must be a whole number up to ${String(MAX_READINESS_KB)}.`)
  }
  return {
    ok: true,
    value: {
      reason: r.reason,
      engineLive: r.engineLive === true,
      attached: r.attached === true,
      ...(logKb === undefined ? {} : { logKb }),
      banner: r.banner
    }
  }
}

/** One line for the report text and the triage view. */
export function formatReadiness(r: FeedbackReadiness): string {
  const size = r.logKb === undefined ? 'log size unknown' : `log ${r.logKb.toLocaleString('en-US')} KB`
  return (
    `Engine readiness: ${r.reason}, live ${r.engineLive ? 'yes' : 'no'}, ` +
    `attached ${r.attached ? 'yes' : 'no'}, ${size}, banner ${r.banner}`
  )
}

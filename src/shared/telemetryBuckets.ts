// telemetryBuckets.ts - the bucket ladders and bucketing functions of the telemetry contract.
//
// Moved verbatim out of telemetry.ts (which re-exports all of it, so no importer moves) when that
// file reached the 400-code-line ceiling. The section is self-contained: numbers and pure functions.

// ---------------------------------------------------------------- buckets
//
// EDGES, not labels: bucket `i` is the number of edges strictly at or below the value, so
// bucket 0 is "below the first edge" and bucket `edges.length` is "at or above the last".
// `edges.length + 1` buckets in total, and TELEMETRY.md prints every range from these arrays.

/** Time from process start to the first window paint. */
export const COLD_START_MS_EDGES = [1_000, 2_500, 5_000, 10_000, 20_000] as const
/** How many character logs the install can see. 1 is the overwhelming common case. */
export const CHAR_COUNT_EDGES = [1, 2, 3, 5, 9] as const
/** Size of the tailed log on disk. A raw byte count is a fingerprint; a decade is not. */
// (1 MB / 10 MB / 100 MB / 512 MB / 2 GB — spelled on one line so the section stays inside the
//  repo's 400-code-line ceiling now that JOS-364's four ladders share it. Same numbers.)
export const LOG_SIZE_BYTES_EDGES = [1_048_576, 10_485_760, 104_857_600, 536_870_912, 2_147_483_648] as const
/** How many alert definitions the user keeps. */
export const ALERT_COUNT_EDGES = [1, 5, 10, 25, 50] as const
/**
 * BYTES THE LOG GREW BY WHILE THE APP WAS NOT RUNNING (JOS-57 scope addition) — 64 KB / 256 KB /
 * 1 MB / 4 MB / 16 MB / 64 MB / 256 MB ⇒ eight buckets.
 *
 * A DELTA, not a size, so it needs its own ladder rather than `LOG_SIZE_BYTES_EDGES`: a whole log
 * is measured in tens or hundreds of megabytes and one evening of play appends a few hundred
 * kilobytes, so the size edges would report almost every launch as bucket 0 and answer nothing.
 * It is bucketed for the same reason the size is — a raw byte count is a fingerprint of one
 * player's evening; a decade is not.
 */
export const NEW_BYTES_EDGES = [65_536, 262_144, 1_048_576, 4_194_304, 16_777_216, 67_108_864, 268_435_456] as const
/**
 * OBSERVED TIMER DRIFT DURING THE REPLAY (JOS-57 scope addition) — 2 / 5 / 10 / 25 / 50 / 100 /
 * 250 ms ⇒ eight buckets.
 *
 * The low edges are where the ANSWER is, which is why three of them sit under 15.6 ms: a heartbeat
 * on an unloaded Windows box should land on its tick edge and drift a millisecond or two, so a p50
 * that has climbed to the 25-50 ms bucket is already the machine failing to schedule us. The top
 * edges bracket what a person feels a whole system do — a hitch, and a freeze.
 */
export const STUTTER_MS_EDGES = [2, 5, 10, 25, 50, 100, 250] as const

// --- the machine class's four ladders (JOS-364). Raw values are not sent: a core count beside a
// --- memory size beside a scale factor is a machine fingerprint, and the questions these exist to
// --- answer ("do stalls cluster on 4-core boxes", "on 4K displays") are answered by ranges.

/** Logical processors (`os.cpus().length`) — 2 / 4 / 6 / 8 / 12 / 16 / 24 ⇒ eight buckets. The
 *  low edges are where the answer is: a 4-thread machine running EQ, a browser and this app is a
 *  different world from a 16-thread one, and the top edges only have to say "plenty". */
export const CPU_COUNT_EDGES = [2, 4, 6, 8, 12, 16, 24] as const
/** Installed memory in WHOLE GIBIBYTES (`os.totalmem()` folded down) — 4 / 8 / 12 / 16 / 24 / 32
 *  / 64 ⇒ eight buckets. Gibibytes rather than bytes so the ladder is readable and so the number
 *  that crosses the wire cannot be a byte-exact machine signature. */
export const TOTAL_MEM_GB_EDGES = [4, 8, 12, 16, 24, 32, 64] as const
/** Attached displays (`screen.getAllDisplays().length`) ⇒ four buckets. Bucket 0 means the app
 *  saw NO display, which is not a number of monitors — it is a machine that answered strangely. */
export const DISPLAY_COUNT_EDGES = [1, 2, 3] as const
/** The primary display's scale factor × 100 — 100% / 125% / 150% / 175% / 200% ⇒ six buckets.
 *  Overlay work is done in device pixels, so a 4K display at 150% is drawing 2.25× the pixels a
 *  100% display is, and that belongs beside every stall reading. */
export const PRIMARY_SCALE_EDGES = [100, 125, 150, 175, 200] as const

/** The bucket index of `value` under `edges`. Non-finite input lands in bucket 0. */
export function bucketOf(value: number, edges: readonly number[]): number {
  if (!Number.isFinite(value)) return 0
  let i = 0
  while (i < edges.length && value >= edges[i]) i++
  return i
}

/** The half-open range bucket `i` covers: `[lo, hi)`, with `hi: null` for the open top. */
export function bucketRange(edges: readonly number[], i: number): { lo: number; hi: number | null } {
  return { lo: i === 0 ? 0 : edges[i - 1], hi: i < edges.length ? edges[i] : null }
}

/** UTC offset in WHOLE HOURS — the coarsest useful "when do people play" signal. */
export const MIN_TZ_OFFSET_HOURS = -12
export const MAX_TZ_OFFSET_HOURS = 14

/** Offset in minutes (`-new Date().getTimezoneOffset()`) → whole hours, clamped. */
export function tzOffsetBucket(offsetMinutes: number): number {
  if (!Number.isFinite(offsetMinutes)) return 0
  const hours = Math.round(offsetMinutes / 60)
  return Math.max(MIN_TZ_OFFSET_HOURS, Math.min(MAX_TZ_OFFSET_HOURS, hours))
}


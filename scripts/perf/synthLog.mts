/**
 * synthLog.mts — A DETERMINISTIC SYNTHETIC LOG for `npm run perf:bench`, built from the committed
 * fixture slices so CI can fold something the size of a real log without the owner's log ever
 * entering git.
 *
 * Every `tests/fixtures/*.log` slice is appended in name order, round after round, until the target
 * size is reached. Each slice's stamps are rewritten FORWARD so it starts an hour after the previous
 * slice ended: the fights never overlap, the epoch anchor (2026-07-28) is behind every line, and the
 * stream is monotonic the way a real log is. Lines carry their own text unchanged.
 *
 * Same fixtures + same target = the same bytes, on every machine.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const STAMP = /^\[\w{3} (\w{3}) (\d{2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})\]/
/** The first slice starts here, after the 2026-07-28 launch anchor. Naive local time, as ms. */
const START = Date.UTC(2026, 7, 1, 8, 0, 0)
const GAP_MS = 3600_000

/** A stamp's naive local time as ms since the epoch (read as UTC, so no zone can move it). */
function naiveMs(line: string): number | null {
  const m = STAMP.exec(line)
  if (!m) return null
  const month = MONTHS.indexOf(m[1])
  if (month < 0) return null
  return Date.UTC(Number(m[6]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]))
}

const two = (n: number): string => String(n).padStart(2, '0')

function stamp(ms: number): string {
  const d = new Date(ms)
  const time = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`
  return `[${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${two(d.getUTCDate())} ${time} ${d.getUTCFullYear()}]`
}

interface Slice {
  lines: string[]
  first: number
  last: number
}

function readSlice(path: string): Slice | null {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/).filter((l) => l.length > 0)
  let first: number | null = null
  let last: number | null = null
  for (const line of lines) {
    const t = naiveMs(line)
    if (t === null) continue
    first ??= t
    last = Math.max(last ?? t, t)
  }
  return first === null || last === null ? null : { lines, first, last }
}

/** The synthetic log's text, at least `targetBytes` long (one whole slice past it at most). */
export function synthesizeLog(fixturesDir: string, targetBytes: number): string {
  const slices = readdirSync(fixturesDir)
    .filter((n) => n.endsWith('.log'))
    .sort()
    .map((n) => readSlice(join(fixturesDir, n)))
    .filter((s): s is Slice => s !== null)
  if (slices.length === 0) throw new Error(`no timestamped *.log fixtures under ${fixturesDir}`)
  const out: string[] = []
  let bytes = 0
  let cursor = START
  while (bytes < targetBytes) {
    for (const s of slices) {
      const shift = cursor - s.first
      for (const line of s.lines) {
        const t = naiveMs(line)
        const text = t === null ? line : stamp(t + shift) + line.slice(26)
        out.push(text)
        bytes += text.length + 1
      }
      cursor = s.last + shift + GAP_MS
      if (bytes >= targetBytes) break
    }
  }
  return out.join('\n') + '\n'
}

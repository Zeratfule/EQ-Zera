// clientSpellCatalog.ts — the catalog rows the wiki lacks, served from the PLAYER'S OWN
// `spells_us.txt` (Rulers of Kunark prep, 2026-12-03, owner ruling). Nothing derived from
// Daybreak's file ships: the rows are built on this machine, on the resist worker, from the file
// this machine has.
//
// GATED TWICE, and either gate failing means the rows simply do not appear:
//
//   * ON THE RESIST TABLE'S OWN VERDICT. `spellTable()` resolves null when the file is missing, is
//     still being written, or has a row layout this build never measured (the unrecognised-format
//     guard in spellTable.ts) — exactly the item-effect fallback's gate (clientSpellRows.ts).
//   * ON KUNARK'S LAUNCH (`shared/kunarkLaunch.ts`). These are the 51-60 disciplines and the
//     patch's new spells; before 2026-12-08 there is nothing on the server they could describe, so
//     they stay hidden and appear on their own on launch day. The clock is the e2e harness's pinned
//     one when `EQ_E2E=1` sets it, the real one otherwise.
//
// ONE WORKER PASS PER FILE VERSION, on first need, never on main's thread. Nothing is written to disk.

import { statSync } from 'node:fs'
import { e2eNowFromEnv } from '../../shared/kunarkLaunch'
import { EMPTY_CLIENT_SUPPLEMENT, gateClientSupplement, type ClientSupplement } from '../data/clientSpellMerge'
import { spellsUsPath, spellTable } from './spellTable'
import { runResistWorker } from './spellsUsMeta'

/** How long a failed worker pass is served as "nothing" before the same file version is retried. */
const RETRY_AFTER_MS = 10 * 60_000

interface Cached {
  /** the file version (size-mtime) this answer is for */
  stamp: string
  supplement: Promise<ClientSupplement | null>
  /** when the worker pass failed, or null while it is pending or succeeded */
  failedAt: number | null
}

let cached: Cached | null = null

function stampOf(path: string): string | null {
  try {
    const st = statSync(path)
    return `${String(st.size)}-${String(Math.round(st.mtimeMs))}`
  } catch {
    return null
  }
}

/** The clock the Kunark gate reads: the e2e harness's pinned one, else the real one. */
export function gateNowMs(): number {
  return e2eNowFromEnv(process.env) ?? Date.now()
}

async function load(): Promise<ClientSupplement | null> {
  if ((await spellTable()) === null) return null
  const path = spellsUsPath()
  const stamp = stampOf(path)
  if (stamp === null) return null
  if (!isFresh(cached, stamp, Date.now())) {
    const entry: Cached = { stamp, failedAt: null, supplement: Promise.resolve(null) }
    entry.supplement = runResistWorker({ path, job: 'supplement' }).then((r) => {
      // A failed worker run is not an answer, but it is REMEMBERED against this file version, so a
      // worker that keeps failing re-reads the 38 MB file at most once per RETRY_AFTER_MS rather
      // than on every hover. A new file version (size or mtime moved) is always asked at once.
      if (!r?.supplement) entry.failedAt = Date.now()
      return r?.supplement ?? null
    })
    cached = entry
  }
  return cached.supplement
}

/** Is the cached answer still the one to serve for this file version, at `nowMs`? */
function isFresh(c: Cached | null, stamp: string, nowMs: number): c is Cached {
  if (c?.stamp !== stamp) return false
  return c.failedAt === null || nowMs - c.failedAt < RETRY_AFTER_MS
}

/**
 * The supplement to merge onto the wiki catalog, or null: before Kunark's launch, with no accepted
 * client file, or when the worker failed. Never rejects.
 */
export async function clientSpellSupplement(nowMs: number = gateNowMs()): Promise<ClientSupplement | null> {
  if (gateClientSupplement(EMPTY_CLIENT_SUPPLEMENT, nowMs) === null) return null
  try {
    return await load()
  } catch {
    return null
  }
}

// ============================================================================
// reconnect.ts - what to do when the engine is alive and the connection to it is not.
// ============================================================================
//
// THE REPORT (KnineDHP, 1.31.20 to 1.31.22, Dec 22-24): Combat sat on "Reading log..." for hours on
// one character and worked on another. The loot answer for that log was 8.7 MB, over the frame limit
// this side enforced, so the client hung up on a healthy engine. The supervisor watches the PROCESS,
// which was fine, so nothing ever dialled again: every request after that failed on the spot.
//
// The limit is raised (ndjson.ts); this is the other half, so that no dropped connection, whatever
// dropped it, is permanent. PURE but for the injected clock and sleep (tests/engineReconnect.test.mts).

import type { EngineClient } from '../../shared/dataServer/client'
import { TransportError } from '../../shared/dataServer/transport'

export const RECONNECT_FIRST_MS = 1_000
export const RECONNECT_MAX_MS = 60_000
/** A connection that lasted this long was a good one: the next drop starts from the first pause. */
export const RECONNECT_HEALTHY_MS = 5 * 60_000

export interface ReconnectDeps {
  readonly now: () => number
  readonly rest: (ms: number) => Promise<void>
  /** errors.log. Fixed text, a transport code and a count: never an engine message or a path. */
  readonly record: (line: string) => void
}

/** Why a connection ended, as one of the transport's own codes; `lost` for anything else. */
export function dropCode(error: unknown): string {
  const cause = error instanceof Error && error.cause !== undefined ? error.cause : error
  return cause instanceof TransportError ? cause.code : 'lost'
}

export interface Reconnector {
  /** A dial succeeded. */
  opened(): void
  /**
   * Redial when this client's connection fails, after a pause and only while `mine` still holds: a
   * respawn or a teardown has its own connection or wants none. Answers the same report for a dial
   * that never became a connection, which the client cannot see.
   */
  watch(client: Pick<EngineClient, 'onState'>, mine: () => boolean, redial: () => void): (error: unknown) => void
}

export function createReconnector(deps: ReconnectDeps): Reconnector {
  let openedAt = 0
  let drops = 0
  const dropped = async (error: unknown, mine: () => boolean, redial: () => void): Promise<void> => {
    if (!mine()) return
    if (openedAt > 0 && deps.now() - openedAt >= RECONNECT_HEALTHY_MS) drops = 0
    drops += 1
    const pause = Math.min(RECONNECT_MAX_MS, RECONNECT_FIRST_MS * 2 ** Math.min(drops - 1, 16))
    // once, then at powers of two: a connection that cannot hold is one story, not a full log
    if ((drops & (drops - 1)) === 0) deps.record(`connection: dropped (${dropCode(error)}), ${String(drops)} in a row; reconnecting`)
    await deps.rest(pause)
    if (mine()) redial()
  }
  return {
    opened() {
      openedAt = deps.now()
    },
    watch(client, mine, redial) {
      const drop = (error: unknown): void => void dropped(error, mine, redial)
      client.onState((state, error) => {
        if (state === 'failed') drop(error)
      })
      return drop
    }
  }
}

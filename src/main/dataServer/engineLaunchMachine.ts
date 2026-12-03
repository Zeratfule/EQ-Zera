// ============================================================================
// engineLaunchMachine.ts — the launch banner's state transitions, with no IO.
// ============================================================================
//
// `engineLaunchState.ts` holds ONE `EngineLaunchSay` and pushes it to the windows when it changes.
// It imports `windows.ts`, which imports Electron, so nothing could drive its transitions in a unit
// test - and the RESTART card (the v1.31.0 "it just spins on reading logs over and over" report)
// made those transitions subtle enough to need one. So the transitions live here as a plain class:
// every method takes the edge, updates the state, and returns it. `engineLaunchState.ts` calls one
// and pushes what comes back; `tests/engineLaunchMachine.test.mts` drives the whole matrix.
//
// ── THE RESTART CARD, AND WHY IT OUTLIVES EVERY EDGE BUT THREE ────────────────────────────────
//
// A `restarting` fault describes engines that DO start: each respawn reaches READY (`fault(null)`),
// attaches (`folding`) and sends progress frames - the three edges that clear an ordinary card - and
// then dies again. Cleared by any of those, the card would vanish a second after it appeared, every
// cycle, and the person would be back to watching an unexplained catch-up. So it is held here and
// carried by those edges instead of `null`. Three things take it down: an engine going LIVE (the
// thing the card says is not happening), the person dismissing it, and a READY that is followed by
// no attach at all (`readyIdle`, armed on a timer by the caller), because then nothing is restarting
// any more and nothing would ever go live to clear it. A TERMINAL fault replaces it: that card says
// something stronger.

import type { EngineFaultSay, EngineLaunchSay, FoldSay } from '../../shared/engineLaunch'
import { ENGINE_LAUNCH_STARTING, foldFrameCounts } from '../../shared/engineLaunch'
import type { FoldProgress } from '../../shared/dataServer/protocol.generated'
import type { EngineFaultCause } from './supervisor'

export class EngineLaunchMachine {
  private current: EngineLaunchSay = ENGINE_LAUNCH_STARTING
  /** The standing restart card, or null. See the header. */
  private restarting: EngineFaultSay | null = null

  say(): EngineLaunchSay {
    return this.current
  }

  /**
   * A LAUNCH IS UNDER WAY (the supervisor's READY-or-gone edge). It does not clear a standing fault:
   * that is the whole of how a crash-loop card stops flickering.
   */
  starting(): EngineLaunchSay {
    if (this.current.fault !== null) return this.current
    return this.to({ phase: 'starting', fold: null, fault: null })
  }

  /** The card's button: it comes down NOW, because the person just asked for something. */
  retrying(): EngineLaunchSay {
    this.restarting = null
    return this.to({ phase: 'starting', fold: null, fault: null })
  }

  /** A historical fold has begun. The measurement starts null: the old one is about another fold. */
  folding(): EngineLaunchSay {
    return this.to({ phase: 'folding', fold: null, fault: this.restarting })
  }

  /** The go-live edge. The bar goes, and so does a restart card. */
  live(): EngineLaunchSay {
    this.restarting = null
    return this.to({ phase: 'live', fold: null, fault: null })
  }

  /** One progress frame. Live-tail frames and frames outside a fold are not recorded. */
  progress(progress: FoldProgress, at: number): EngineLaunchSay {
    if (!foldFrameCounts(this.current.phase, progress.live)) return this.current
    const fold: FoldSay = {
      pct: progress.pct,
      offset: progress.offset,
      logSize: progress.logSize,
      events: progress.events,
      at
    }
    return this.to({ phase: 'folding', fold, fault: this.restarting })
  }

  /**
   * The supervisor's fault edge: a diagnosis, or `null` for a launch that reached READY. A terminal
   * diagnosis replaces a restart card outright.
   */
  fault(cause: EngineFaultCause | null, lookedIn: readonly string[]): EngineLaunchSay {
    if (cause === null) return this.to({ phase: 'starting', fold: null, fault: this.restarting })
    this.restarting = null
    return this.to({
      phase: cause.kind === 'no-binary' ? 'absent' : 'failed',
      fold: null,
      fault: {
        kind: cause.kind,
        attempts: cause.attempts,
        lookedIn: cause.kind === 'no-binary' ? lookedIn : [],
        detail: cause.detail
      }
    })
  }

  /**
   * The supervisor's restart edge. Ignored under a terminal card, which already says more. The
   * phase and the fold measurement are kept, so the catch-up bar stays beside the card.
   */
  restart(cause: EngineFaultCause): EngineLaunchSay {
    const phase = this.current.phase
    if (phase === 'failed' || phase === 'absent') return this.current
    this.restarting = { kind: 'restarting', attempts: cause.attempts, lookedIn: [], detail: cause.detail }
    return this.to({
      phase: phase === 'live' ? 'starting' : phase,
      fold: this.current.fold,
      fault: this.restarting
    })
  }

  /**
   * A READY with no attach behind it, a while later (the caller's timer). Nothing is restarting and
   * nothing will go live to take the card down, so it comes down here - only from `starting`, which
   * is exactly "ready, and no fold began".
   */
  readyIdle(): EngineLaunchSay {
    if (this.restarting === null || this.current.phase !== 'starting') return this.current
    this.restarting = null
    return this.to({ phase: 'starting', fold: null, fault: null })
  }

  private to(next: EngineLaunchSay): EngineLaunchSay {
    this.current = next
    return next
  }
}

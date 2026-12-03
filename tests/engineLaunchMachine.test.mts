// THE LAUNCH BANNER'S TRANSITIONS, and the restart card's in particular (the v1.31.0 "it just spins
// on reading logs over and over" report). `engineLaunchMachine.ts` says why that card has to
// outlive the edges that clear every other one; this suite holds it to that, edge by edge.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EngineLaunchMachine } from '../src/main/dataServer/engineLaunchMachine'
import type { FoldProgress } from '../src/shared/dataServer/protocol.generated'

const RESTART = { kind: 'restarting' as const, attempts: 3, detail: null }

function frame(pct: number, live = false): FoldProgress {
  return { pct, offset: pct * 10, logSize: 1000, events: pct, live }
}

/** A machine with a restart card up during a respawn's fold. */
function restarting(): EngineLaunchMachine {
  const m = new EngineLaunchMachine()
  m.folding()
  m.restart(RESTART)
  return m
}

test('THE RESTART CARD SURVIVES THE EDGES EVERY RESPAWN WALKS THROUGH', () => {
  const m = restarting()
  assert.equal(m.say().fault?.kind, 'restarting')
  // The engine dies and a new one launches: gone, READY, attach, progress.
  assert.equal(m.starting().fault?.kind, 'restarting', 'a launch beginning keeps it')
  assert.equal(m.fault(null, []).fault?.kind, 'restarting', 'READY keeps it')
  assert.equal(m.folding().fault?.kind, 'restarting', 'the respawn attach keeps it')
  const withBar = m.progress(frame(40), 1)
  assert.equal(withBar.fault?.kind, 'restarting', 'progress keeps it')
  assert.equal(withBar.fold?.pct, 40, '…and the catch-up bar is still measured beside it')
})

test('…AND THE RESTART EDGE KEEPS THE BAR IT ARRIVES ON', () => {
  const m = new EngineLaunchMachine()
  m.folding()
  m.progress(frame(25), 1)
  const said = m.restart(RESTART)
  assert.equal(said.phase, 'folding')
  assert.equal(said.fold?.pct, 25)
})

test('GOING LIVE TAKES IT DOWN, AND SO DOES THE PERSON', () => {
  const live = restarting()
  assert.equal(live.live().fault, null)
  assert.equal(live.fault(null, []).fault, null, 'and a later READY does not bring it back')
  const dismissed = restarting()
  assert.equal(dismissed.retrying().fault, null)
  assert.equal(dismissed.folding().fault, null)
})

test('A TERMINAL FAULT OVERRIDES IT, AND A RESTART CANNOT OVERRIDE A TERMINAL FAULT', () => {
  const m = restarting()
  const terminal = m.fault({ kind: 'exited', attempts: 3, detail: null }, [])
  assert.equal(terminal.phase, 'failed')
  assert.equal(terminal.fault?.kind, 'exited')
  assert.equal(m.restart(RESTART).fault?.kind, 'exited', 'the stronger card stays')
  // …and the restart card is not waiting underneath it for the next READY.
  assert.equal(m.fault(null, []).fault, null)
})

test('A READY WITH NO FOLD BEHIND IT LETS THE CARD GO - and a fold that began keeps it', () => {
  const idle = restarting()
  idle.fault(null, [])
  assert.equal(idle.readyIdle().fault, null, 'nothing is restarting, nothing will go live')
  const busy = restarting()
  busy.fault(null, [])
  busy.folding()
  assert.equal(busy.readyIdle().fault?.kind, 'restarting', 'a fold began: the timer is stale')
})

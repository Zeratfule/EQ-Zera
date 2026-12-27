// feedbackPerfMemory.test.mts — a bug report's memory total, split by which part of the app holds it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldFeedbackPerf, formatPerfState, validatePerf, type FeedbackPerfState } from '../src/shared/feedbackPerf'
import { foldPerfMemory } from '../src/shared/feedbackPerfMemory'

const NOW = 1_800_000_000_000
const row = (type: string, mb: number): { type: string; memory: { workingSetSize: number } } => ({ type, memory: { workingSetSize: mb * 1024 } })
const METRICS = [row('Browser', 280), row('GPU', 5000), row('Tab', 260), row('Tab', 130), row('Tab', 120), row('Utility', 53)]
const SPLIT = { mainMb: 280, gpuMb: 5000, windows: 3, windowsMb: 510, biggestWindowMb: 260, otherMb: 53 }

const STATE: FeedbackPerfState = {
  overlaysOpen: 2,
  overlaysLocked: 0,
  presenceOn: false,
  ringOn: false,
  freeMemMb: 9000,
  workingSetMb: 5843,
  cpuCount: 16,
  totalMemGb: 32,
  gpuVendor: 'amd',
  gpuCompositing: 'hardware',
  eqWindowMode: 'fullscreen'
}
const block = (state: FeedbackPerfState): NonNullable<ReturnType<typeof foldFeedbackPerf>> => {
  const perf = foldFeedbackPerf({ main: [{ at: NOW - 5000, lateMs: 900 }], worker: [], tail: [], state }, NOW)
  assert.ok(perf)
  return perf
}

test('the process list splits by kind, and the parts add up to the total', () => {
  assert.deepEqual(foldPerfMemory(METRICS), SPLIT)
  assert.equal(SPLIT.mainMb + SPLIT.gpuMb + SPLIT.windowsMb + SPLIT.otherMb, 5843)
  assert.deepEqual(foldPerfMemory([{ type: 'Tab' }]), { mainMb: 0, gpuMb: 0, windows: 1, windowsMb: 0, biggestWindowMb: 0, otherMb: 0 })
})

test('the machine line names the split after the total, and an older report still prints just the total', () => {
  assert.match(formatPerfState(block({ ...STATE, memory: SPLIT })), /us 5843 MB \(main 280, gpu 5000, 3 windows 510, biggest 260, other 53\)$/)
  assert.match(formatPerfState(block(STATE)), /us 5843 MB$/)
})

test('the split survives the validator; absent is fine, malformed is named', () => {
  const sent = block({ ...STATE, memory: SPLIT })
  const ok = validatePerf(JSON.parse(JSON.stringify(sent)))
  assert.ok(ok.ok)
  assert.deepEqual(ok.value?.state.memory, SPLIT)
  const old = validatePerf(JSON.parse(JSON.stringify(block(STATE))))
  assert.ok(old.ok && old.value !== null && !('memory' in old.value.state))
  const bad = validatePerf({ ...sent, state: { ...sent.state, memory: { ...SPLIT, gpuMb: 1.5 } } })
  assert.equal(bad.ok ? '' : bad.field, 'env.perf.state.memory.gpuMb')
})

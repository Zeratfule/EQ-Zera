// feedbackPerfMemory.ts — WHICH PART OF THE APP HOLDS THE MEMORY a bug report totals.
//
// A report said `us 8032 MB` (2026-12-26) and nothing in it could say whether that was the graphics
// process, one window that grew, or many windows adding up; three soak runs here held at 2 GB. So
// the total now travels with its split. Working sets, like the total they split: shared pages are
// counted once per process, so the parts add up to the total and both read high.
//
// Whole megabytes and counts only, on the block's own terms (feedbackPerf.ts). ADDITIVE: absent on
// every report from an older build. PURE, because the ingest bundles it.

import type { RawProcessMetric } from './perf'

export interface FeedbackPerfMemory {
  mainMb: number
  gpuMb: number
  /** the app's windows: the main one, each overlay, the tray menu */
  windows: number
  windowsMb: number
  /** the largest single window: near the average is "many windows", far above it is one that grew */
  biggestWindowMb: number
  otherMb: number
}

export const PERF_MEMORY_FIELDS = ['mainMb', 'gpuMb', 'windows', 'windowsMb', 'biggestWindowMb', 'otherMb'] as const

/** Electron's process list, split. `workingSetSize` is kilobytes, and `Tab` is its word for a window. */
export function foldPerfMemory(metrics: readonly RawProcessMetric[]): FeedbackPerfMemory {
  const kb = { main: 0, gpu: 0, windows: 0, biggest: 0, other: 0 }
  let windows = 0
  for (const m of metrics) {
    const size = m.memory?.workingSetSize ?? 0
    if (m.type === 'Browser') kb.main += size
    else if (m.type === 'GPU') kb.gpu += size
    else if (m.type === 'Tab') {
      windows++
      kb.windows += size
      kb.biggest = Math.max(kb.biggest, size)
    } else kb.other += size
  }
  const mb = (n: number): number => Math.max(0, Math.round(n / 1024))
  return { mainMb: mb(kb.main), gpuMb: mb(kb.gpu), windows, windowsMb: mb(kb.windows), biggestWindowMb: mb(kb.biggest), otherMb: mb(kb.other) }
}

/** The split, for the end of the machine line; empty when the report carries none. */
export function formatPerfMemory(m: FeedbackPerfMemory | undefined): string {
  if (m === undefined) return ''
  return ` (main ${m.mainMb}, gpu ${m.gpuMb}, ${m.windows} windows ${m.windowsMb}, biggest ${m.biggestWindowMb}, other ${m.otherMb})`
}

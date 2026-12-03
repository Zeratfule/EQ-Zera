// main/perfProcesses.ts - the I/O half of the popover's per-process rows (perf plan M4).
//
// `shared/perfProcesses.ts` holds the rules; this only reads what they need: Electron's process
// list, which renderer pid belongs to which window (each window's own page URL), and main's heap.
// Runs inside the HUD sampler's 2 s beat, so only while the HUD is switched on.

import { app, webContents } from 'electron'
import {
  mainHeapOf,
  processDetails,
  rendererLabel,
  type PerfMainHeap,
  type PerfProcessDetail,
  type RawProcessDetail
} from '../shared/perfProcesses'

/** Renderer pid to the window it draws. Two windows on one pid (never today) keep the first. */
function rendererLabels(): Map<number, string> {
  const labels = new Map<number, string>()
  for (const wc of webContents.getAllWebContents()) {
    if (wc.isDestroyed()) continue
    const pid = wc.getOSProcessId()
    if (pid > 0 && !labels.has(pid)) labels.set(pid, rendererLabel(wc.getURL()))
  }
  return labels
}

/** One sample's per-process rows and main's heap. */
export function processSampleRows(metrics: readonly RawProcessDetail[]): {
  processes: PerfProcessDetail[]
  mainHeap: PerfMainHeap
} {
  return {
    processes: processDetails(metrics, process.pid, rendererLabels()),
    mainHeap: mainHeapOf(process.memoryUsage())
  }
}

/** Electron's process list, typed as this module reads it. */
export function appMetricsDetail(): RawProcessDetail[] {
  return app.getAppMetrics()
}

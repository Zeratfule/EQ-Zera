// shared/perfProcesses.ts - THE PER-PROCESS ROWS of the performance popover (perf plan M4, 2026-12-03).
//
// `shared/perf.ts aggregateMetrics` folds Electron's process list into one row per TYPE, which
// answers "how much do the renderers cost" but not "which window is the 170 MB one", and it reads
// only the working set. The perf plan's first finding was a per-PROCESS one (a capture utility
// started by one listener, a con-card overlay renderer that draws nothing at rest), so the popover
// now also lists every process: what it is, its working set AND its private bytes, and its CPU.
// Main's own heap is beside them, because about 340 MB of main is the app's own state and the
// working set alone cannot say whether that is JS heap, buffers or code.
//
// PURE, zero imports, for `shared/perf.ts`'s reason: `tests/perfProcesses.test.mts` pins it.

/** One process as Electron reports it, with the fields this file reads. Units are Electron's (KB). */
export interface RawProcessDetail {
  pid?: number
  type: string
  serviceName?: string
  name?: string
  cpu?: { percentCPUUsage?: number }
  memory?: { workingSetSize?: number; privateBytes?: number }
}

/** One popover row. MB rounded to whole numbers like the type table; `privateMb` null when absent. */
export interface PerfProcessDetail {
  pid: number
  /** What a person calls it: `main`, `main window`, `overlay: fight`, `GPU`, `utility: Audio Service`. */
  label: string
  cpuPercent: number
  memoryMb: number
  privateMb: number | null
}

/** Main's own heap, from `process.memoryUsage()`, in MB. */
export interface PerfMainHeap {
  rssMb: number
  heapUsedMb: number
  heapTotalMb: number
  externalMb: number
  arrayBuffersMb: number
}

const finite = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const mb = (bytes: number): number => Math.round(bytes / (1024 * 1024))

/**
 * A renderer's label from the URL its window loaded. The pages are this app's own
 * (`index.html`, `overlay.html?kind=<kind>`, `tray.html`, `cursor.html`); anything else is
 * `renderer` rather than a guess, and a URL is never echoed (it could carry a dev server port).
 */
export function rendererLabel(url: string): string {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'renderer'
  }
  const page = parsed.pathname.split('/').pop() ?? ''
  if (page === 'overlay.html') {
    const kind = parsed.searchParams.get('kind') ?? ''
    return /^[A-Za-z0-9_-]{1,32}$/.test(kind) ? `overlay: ${kind}` : 'overlay'
  }
  if (page === '' || page === 'index.html') return 'main window'
  if (page === 'tray.html') return 'tray menu'
  if (page === 'cursor.html') return 'cursor ring'
  return 'renderer'
}

function labelOf(m: RawProcessDetail, mainPid: number, labels: ReadonlyMap<number, string>): string {
  const pid = finite(m.pid)
  if (m.type === 'Browser' || pid === mainPid) return 'main'
  const known = labels.get(pid)
  if (known !== undefined) return known
  if (m.type === 'Tab') return 'renderer'
  if (m.type === 'GPU') return 'GPU'
  if (m.type === 'Utility') return `utility: ${m.serviceName ?? m.name ?? 'unknown'}`
  return m.type.toLowerCase()
}

/**
 * Every process as a row, main first, then by working set (largest first) so the one to look at
 * is near the top. `labels` maps a renderer's pid to its window (`rendererLabel`), built by main.
 */
export function processDetails(
  metrics: readonly RawProcessDetail[],
  mainPid: number,
  labels: ReadonlyMap<number, string>
): PerfProcessDetail[] {
  const rows = metrics.map((m) => {
    const priv = m.memory?.privateBytes
    return {
      pid: finite(m.pid),
      label: labelOf(m, mainPid, labels),
      cpuPercent: Math.round(finite(m.cpu?.percentCPUUsage) * 10) / 10,
      memoryMb: Math.round(finite(m.memory?.workingSetSize) / 1024),
      privateMb: typeof priv === 'number' && Number.isFinite(priv) ? Math.round(priv / 1024) : null
    }
  })
  return rows.sort((a, b) => {
    if (a.label === 'main' && b.label !== 'main') return -1
    if (b.label === 'main' && a.label !== 'main') return 1
    return b.memoryMb - a.memoryMb || a.pid - b.pid
  })
}

/** `process.memoryUsage()` in MB. */
export function mainHeapOf(usage: {
  rss: number
  heapUsed: number
  heapTotal: number
  external: number
  arrayBuffers: number
}): PerfMainHeap {
  return {
    rssMb: mb(usage.rss),
    heapUsedMb: mb(usage.heapUsed),
    heapTotalMb: mb(usage.heapTotal),
    externalMb: mb(usage.external),
    arrayBuffersMb: mb(usage.arrayBuffers)
  }
}

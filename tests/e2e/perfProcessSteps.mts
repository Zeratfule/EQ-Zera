/**
 * perfProcessSteps.mts - the per-process half of the Performance spec (perf plan R1 + M4,
 * 2026-12-03). Split out of perf.e2e.mts so that file stays under its size ceiling.
 *
 *   * NO CAPTURE SERVICE AT REST (R1). A `navigator.mediaDevices` `devicechange` listener on its own
 *     made Chromium start the VideoCaptureService (130 MB working set) and the AudioService at
 *     launch. The listener is gone; this asserts, off Electron's own process list, that a launched
 *     app with nothing asked of it runs no capture utility. The AudioService is NOTED rather than
 *     asserted: it legitimately starts the first time an alert actually plays a sound.
 *   * THE POPOVER NAMES EVERY PROCESS (M4): the main process, the main window by name, and the
 *     private bytes beside the working set.
 */
import type { ElectronApplication, Page } from 'playwright-core'
import { check, note } from './appHarness.mjs'

interface MetricRow {
  type: string
  serviceName?: string
  name?: string
}

export async function stepNoCaptureAtRest(app: ElectronApplication): Promise<void> {
  const rows = (await app.evaluate(({ app: a }) =>
    a.getAppMetrics().map((m) => ({
      type: m.type,
      serviceName: (m as { serviceName?: string }).serviceName,
      name: (m as { name?: string }).name
    }))
  )) as MetricRow[]
  const utilities = rows.filter((r) => r.type === 'Utility').map((r) => `${r.serviceName ?? ''} ${r.name ?? ''}`)
  check(
    'no video-capture utility process runs at rest (no media-device listener, perf plan R1)',
    !utilities.some((u) => /video_capture|video capture/i.test(u)),
    utilities.join(' | ')
  )
  if (utilities.some((u) => /audio/i.test(u))) note(`an audio service is running: ${utilities.join(' | ')}`)
}

export async function stepPopoverNamesProcesses(page: Page): Promise<void> {
  // `stepPopover` closes the popover on its way out; open it again for this read, and close it after.
  await page.click('[data-testid="perf-chip"]')
  await page.waitForSelector('[data-testid="perf-popover-processes"]', { timeout: 15_000 }).catch(() => undefined)
  const text = await page.evaluate(
    () => (document.querySelector('[data-testid="perf-popover-processes"]') as HTMLElement | null)?.innerText ?? ''
  )
  const flat = text.replace(/\s+/g, ' ').trim()
  check(
    'the popover lists every process: main, the main window by name, and private bytes',
    /\bmain\b/.test(flat) && /main window/.test(flat) && /private/.test(flat) && /main heap/.test(flat),
    flat.slice(0, 200)
  )
  await page.keyboard.press('Escape')
}

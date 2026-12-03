// perfProcesses.test.mts - the performance popover's per-process rows (src/shared/perfProcesses.ts,
// perf plan M4): which window a renderer is, Electron's KB turned into MB, private bytes kept
// distinct from "not reported", and main always first.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mainHeapOf, processDetails, rendererLabel } from '../src/shared/perfProcesses'

test('a renderer is named by the page its window loaded, and nothing else is echoed', () => {
  assert.equal(rendererLabel('file:///C:/app/out/renderer/index.html'), 'main window')
  assert.equal(rendererLabel('http://localhost:5173/'), 'main window')
  assert.equal(rendererLabel('file:///C:/app/out/renderer/overlay.html?kind=fight'), 'overlay: fight')
  assert.equal(rendererLabel('http://localhost:5173/overlay.html?kind=conCard'), 'overlay: conCard')
  assert.equal(rendererLabel('file:///x/overlay.html?kind=%3Cscript%3E'), 'overlay')
  assert.equal(rendererLabel('file:///x/tray.html'), 'tray menu')
  assert.equal(rendererLabel('file:///x/cursor.html'), 'cursor ring')
  assert.equal(rendererLabel('https://example.com/some/page'), 'renderer')
  assert.equal(rendererLabel('not a url'), 'renderer')
})

test('every process is a row: main first, then largest working set, with private bytes when reported', () => {
  const rows = processDetails(
    [
      { pid: 20, type: 'Tab', cpu: { percentCPUUsage: 0.26 }, memory: { workingSetSize: 150 * 1024, privateBytes: 90 * 1024 } },
      { pid: 30, type: 'GPU', memory: { workingSetSize: 152 * 1024 } },
      { pid: 10, type: 'Browser', cpu: { percentCPUUsage: 4.44 }, memory: { workingSetSize: 427 * 1024, privateBytes: 395 * 1024 } },
      { pid: 40, type: 'Utility', serviceName: 'Audio Service', memory: { workingSetSize: 88 * 1024, privateBytes: 10 * 1024 } },
      { pid: 21, type: 'Tab', memory: { workingSetSize: 231 * 1024 } }
    ],
    10,
    new Map([
      [20, 'overlay: fight'],
      [21, 'main window']
    ])
  )
  assert.deepEqual(
    rows.map((r) => [r.label, r.memoryMb, r.privateMb, r.cpuPercent]),
    [
      ['main', 427, 395, 4.4],
      ['main window', 231, null, 0],
      ['GPU', 152, null, 0],
      ['overlay: fight', 150, 90, 0.3],
      ['utility: Audio Service', 88, 10, 0]
    ]
  )
})

test('main heap is process.memoryUsage in whole MB', () => {
  const MB = 1024 * 1024
  assert.deepEqual(
    mainHeapOf({ rss: 400 * MB, heapUsed: 120.4 * MB, heapTotal: 150 * MB, external: 30.6 * MB, arrayBuffers: 12 * MB }),
    { rssMb: 400, heapUsedMb: 120, heapTotalMb: 150, externalMb: 31, arrayBuffersMb: 12 }
  )
})

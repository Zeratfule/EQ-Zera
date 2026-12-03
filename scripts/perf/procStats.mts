/**
 * procStats.mts — CPU and memory of one child process, for `npm run perf:bench`.
 *
 * The same koffi reads `src/main/processSample.ts` makes (never `powershell.exe`, see that file),
 * plus the three numbers a bench needs and the panel does not: PRIVATE bytes (what the process
 * commits, the number the perf plan compares), and the OS's own PEAK private bytes and peak working
 * set, which catch a spike between two samples. Windows only; elsewhere every read is `null`.
 */
import type { IKoffiLib } from 'koffi'
import { createRequire } from 'node:module'

export interface ProcStats {
  cpuMs: number
  workingSetBytes: number
  peakWorkingSetBytes: number
  privateBytes: number
  peakPrivateBytes: number
}

type Win32Fn = (...args: unknown[]) => unknown

/** PROCESS_MEMORY_COUNTERS on x64: cb, PageFaultCount, then eight SIZE_Ts. */
const COUNTERS_BYTES = 72
const PEAK_WS = 8
const WS = 16
const PAGEFILE = 56
const PEAK_PAGEFILE = 64
const QUERY_AND_READ = 0x0400 | 0x0010
const TICKS_PER_MS = 10_000n

export function processStatsReader(): (pid: number) => ProcStats | null {
  if (process.platform !== 'win32') return () => null
  const require = createRequire(import.meta.url)
  const koffi = require('koffi') as { load(name: string): IKoffiLib }
  const kernel32 = koffi.load('kernel32.dll')
  const psapi = koffi.load('psapi.dll')
  const bind = (lib: IKoffiLib, proto: string): Win32Fn => lib.func(proto) as Win32Fn
  const OpenProcess = bind(kernel32, 'void *__stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)')
  const CloseHandle = bind(kernel32, 'bool __stdcall CloseHandle(void *h)')
  const GetProcessTimes = bind(
    kernel32,
    'bool __stdcall GetProcessTimes(void *h, _Out_ void *c, _Out_ void *e, _Out_ void *k, _Out_ void *u)'
  )
  const GetProcessMemoryInfo = bind(psapi, 'bool __stdcall GetProcessMemoryInfo(void *h, _Out_ void *counters, uint32 cb)')
  const [c, e, k, u] = [0, 1, 2, 3].map(() => Buffer.alloc(8))
  const counters = Buffer.alloc(COUNTERS_BYTES)
  const at = (off: number): number => Number(counters.readBigUInt64LE(off))
  return (pid) => {
    const h = OpenProcess(QUERY_AND_READ, false, pid)
    if (h === null || h === undefined || h === 0) return null
    try {
      counters.fill(0)
      counters.writeUInt32LE(COUNTERS_BYTES, 0)
      if (GetProcessTimes(h, c, e, k, u) !== true) return null
      if (GetProcessMemoryInfo(h, counters, COUNTERS_BYTES) !== true) return null
      return {
        cpuMs: Number((k.readBigUInt64LE(0) + u.readBigUInt64LE(0)) / TICKS_PER_MS),
        workingSetBytes: at(WS),
        peakWorkingSetBytes: at(PEAK_WS),
        privateBytes: at(PAGEFILE),
        peakPrivateBytes: at(PEAK_PAGEFILE)
      }
    } finally {
      CloseHandle(h)
    }
  }
}

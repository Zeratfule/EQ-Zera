/**
 * perf-bench.mts — WHAT THE ENGINE COSTS, PHASE BY PHASE, GATED (perf plan 2026-12-03, §4).
 *
 *   npm run perf:bench                       synthetic log, release engine, gate vs docs/perf/budget.json
 *   npm run perf:bench -- --log <eqlog>      a real log instead (local only; prints, never gates)
 *   npm run perf:bench -- --write-budget     re-baseline the budget from this run (on purpose only)
 *
 * Flags: --bin <zengine.exe> (default engine/target/release), --label <name>, --idle <s> (30),
 * --poll <s> (35), --synthetic-mb <n> (40), --out <file.json>, --tolerance <0.10>, --no-gate.
 *
 * THE INPUT. By default a deterministic synthetic log (`perf/synthLog.mts`): the committed fixture
 * slices, appended with their stamps moved forward. The owner's log never enters git or CI. Point
 * `--log` at a real log to measure it locally; the engine only READS it, and every state the run
 * writes goes to a fresh temp directory, never the app's userData or the game folder.
 *
 * THE PHASES, against the real binary over the real protocol (the app's own client code):
 *   1. COLD: spawn, attach with a fresh state dir, wait for `live`. Scan ms, attach-to-live ms,
 *      peak and live private bytes and working set (the OS's own peaks, so nothing is missed
 *      between samples).
 *   2. IDLE: nothing asked for `--idle` seconds. CPU % of one core.
 *   3. POLLED: the fight overlay (maxSegments 30) and the Combat tab (100 + timeline) at 1 Hz each,
 *      as the app asks. CPU %, JSON bytes per second, p50 and p95 latency.
 *   4. MODULES: every module snapshot's size.
 *   5. WARM: a second engine on the SAME state dir. The run waits out the engine's 60 s state write
 *      first, so the resist ledger and message overlay have been rewritten - exactly what a play
 *      session does - and the warm start must still restore its checkpoint and answer every surface
 *      (combat and each module) exactly as the cold engine did.
 *
 * THE GATE. Every metric in the budget is lower-is-better; a run more than `--tolerance` (10%) over
 * its budget fails, and so do a warm start that missed and one that answered differently. Times and
 * bytes are claims about a MACHINE: the committed budget is the owner's desktop, so re-baseline
 * (`--write-budget`) when the gate moves to another one. A real-log run (`--log`) prints and never
 * gates. The Rust half of the budget is allocator-exact and machine-free: `cargo test -p fold --test
 * heap_budget` and `cargo test -p knowledge --test heap_budget` (both run in `cargo test`).
 *
 * AGAINST THE OWNER'S LOG, LOCALLY (read-only; nothing is written beside it):
 *   cargo build --release -p zengine -p parity --manifest-path engine/Cargo.toml
 *   npm run perf:bench -- --log "<...>/Logs/eqlog_<Name>_<server>.txt" --label before --out <dir>/before.json
 * and for an ACCURACY proof of an engine change, every answer a surface can read, before and after:
 *   engine/target/release/parity <log> --character <Name> --answers --lane > before.ndjson
 *   (rebuild with the change, same command > after.ndjson)
 *   npx tsx scripts/engine-answers-diff.mts before.ndjson after.ndjson
 * Keep both outputs out of git: they are derived from the log.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createEngineClient } from '../src/shared/dataServer/client'
import { createNdjsonTransport } from '../src/shared/dataServer/ndjson'
import type { ClientMessage, EngineMessage, PerfSnapshotResult } from '../src/shared/dataServer/protocol.generated'
import { ENGINE_BIN_NAME, parseAnnounce } from '../src/main/dataServer/engineProtocol'
import { connectToEngine } from '../src/main/dataServer/socketChannel'
import { mintToken } from '../src/main/dataServer/token'
import { hostClockHint } from '../src/main/dataServer/hostClock'
import { processStatsReader, type ProcStats } from './perf/procStats.mjs'
import { synthesizeLog } from './perf/synthLog.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BUDGET = join(ROOT, 'docs', 'perf', 'budget.json')
const MODULES = ['character', 'outputFiles', 'roster', 'buffs', 'buffTimers', 'loot', 'resist', 'respawn', 'progression', 'kills', 'combo', 'coin', 'consider', 'deaths', 'eventFeed', 'timers', 'alerts']
const GIVE_UP_MS = 15 * 60_000

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const flag = (name: string): boolean => process.argv.includes(`--${name}`)
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const mb = (b: number): number => Math.round((b / 1048576) * 10) / 10
const read = processStatsReader()

type Client = ReturnType<typeof createEngineClient>
interface Engine {
  child: ChildProcess
  client: Client
  pid: number
  stderr: string[]
}

async function launch(bin: string): Promise<Engine> {
  const token = mintToken()
  const child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const stderr: string[] = []
  child.stderr?.on('data', (d: Buffer) => stderr.push(d.toString()))
  child.stdin?.write(`${token}\n`)
  let port = 0
  for await (const line of createInterface({ input: child.stdout })) {
    const a = parseAnnounce(line)
    if (a) {
      port = a.port
      break
    }
  }
  if (!port || child.pid === undefined) throw new Error('the engine never announced a port')
  const client = createEngineClient({ token })
  client.attach(createNdjsonTransport<ClientMessage, EngineMessage>(await connectToEngine(port, 5000)))
  return { child, client, pid: child.pid, stderr }
}

function stats(e: Engine): ProcStats {
  const s = read(e.pid)
  if (!s) throw new Error('cannot read the engine process (perf:bench needs Windows)')
  return s
}

async function attachToLive(e: Engine, log: string, stateDir: string): Promise<{ perf: PerfSnapshotResult; ms: number }> {
  const clock = hostClockHint(new Date(), () => Intl.DateTimeFormat().resolvedOptions().timeZone)
  const t0 = Date.now()
  await e.client.request('session.attach', { logPath: log, stateDir, clock })
  for (;;) {
    const perf = await e.client.request('perf.snapshot', {})
    if (perf.status === 'live') return { perf, ms: Date.now() - t0 }
    if (Date.now() - t0 > GIVE_UP_MS) throw new Error(`never live (last status ${perf.status})`)
    await sleep(100)
  }
}

/** Fold to live and read what that cost. */
async function landing(e: Engine, log: string, stateDir: string): Promise<Record<string, number>> {
  const { perf, ms } = await attachToLive(e, log, stateDir)
  await sleep(2000)
  const s = stats(e)
  return {
    events: perf.events ?? 0,
    scanMs: perf.ingest.scanMs ?? 0,
    attachToLiveMs: ms,
    peakPrivateMb: mb(s.peakPrivateBytes),
    livePrivateMb: mb(s.privateBytes),
    peakWorkingSetMb: mb(s.peakWorkingSetBytes),
    liveWorkingSetMb: mb(s.workingSetBytes)
  }
}

async function cpuOver(e: Engine, seconds: number, work?: () => Promise<void>): Promise<number> {
  const a = stats(e).cpuMs
  const t0 = Date.now()
  const end = t0 + seconds * 1000
  while (Date.now() < end) {
    const s0 = Date.now()
    if (work) await work()
    await sleep(Math.max(0, 1000 - (Date.now() - s0)))
  }
  return Math.round(((100 * (stats(e).cpuMs - a)) / (Date.now() - t0)) * 100) / 100
}

async function waitFor(done: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) return false
    await sleep(250)
  }
  return true
}

const pct = (xs: number[], p: number): number => {
  const s = [...xs].sort((x, y) => x - y)
  return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10
}

async function polled(e: Engine, seconds: number): Promise<Record<string, number>> {
  const lat: number[] = []
  let bytes = 0
  const t0 = Date.now()
  const cpuPct = await cpuOver(e, seconds, async () => {
    for (const opts of [{ maxSegments: 30 }, { maxSegments: 100, timeline: true, showUnparsed: false }]) {
      const a = performance.now()
      const r = await e.client.request('combat.snapshot', { opts })
      lat.push(performance.now() - a)
      bytes += JSON.stringify(r).length
    }
  })
  return { cpuPct, kbPerSec: Math.round(bytes / 1024 / ((Date.now() - t0) / 1000)), p50Ms: pct(lat, 0.5), p95Ms: pct(lat, 0.95) }
}

async function moduleSizes(e: Engine): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const m of MODULES) {
    try {
      out[`${m}.kb`] = Math.round(JSON.stringify(await e.client.request('module.snapshot', { module: m })).length / 102.4) / 10
    } catch {
      // A module this build does not register.
    }
  }
  return out
}

/** What every surface reads at the landing, for the cold/warm identity check. */
async function surfaces(e: Engine): Promise<Record<string, string>> {
  // `now` is the wall clock the answer was taken at, the one field two engines cannot share.
  const { now: _now, ...combat } = await e.client.request('combat.snapshot', { opts: { maxSegments: 100_000 } })
  const parts: Record<string, string> = { combat: JSON.stringify(combat) }
  for (const m of MODULES) parts[m] = JSON.stringify(await e.client.request('module.snapshot', { module: m }).catch(() => null))
  return parts
}

/** The surfaces whose answer moved between two engines. */
const moved = (a: Record<string, string>, b: Record<string, string>): string[] => Object.keys(a).filter((k) => a[k] !== b[k])

/** The engine's own diagnostic lines about its state files and checkpoint (paths and counts only). */
const diagnostics = (e: Engine): string[] =>
  e.stderr
    .join('')
    .split(/\r?\n/)
    .filter((l) => /\] (state|checkpoint):/.test(l))

function prepareLog(): { log: string; synthetic: boolean; cleanup: string | null } {
  const real = arg('log')
  if (real) return { log: real, synthetic: false, cleanup: null }
  const dir = mkdtempSync(join(tmpdir(), 'eqz-perf-log-'))
  const log = join(dir, 'eqlog_Primitive_freeport.txt')
  writeFileSync(log, synthesizeLog(join(ROOT, 'tests', 'fixtures'), Number(arg('synthetic-mb') ?? '40') * 1048576))
  return { log, synthetic: true, cleanup: dir }
}

async function run(bin: string, log: string, stateDir: string): Promise<Record<string, unknown>> {
  const cold = await launch(bin)
  const coldLanding = await landing(cold, log, stateDir)
  const coldSurfaces = await surfaces(cold)
  const idle = { cpuPct: await cpuOver(cold, Number(arg('idle') ?? '30')) }
  const poll = await polled(cold, Number(arg('poll') ?? '35'))
  const modules = await moduleSizes(cold)
  // The session's own state write lands on the 60th live beat; wait it out, so the warm start below
  // always meets files the engine rewrote, as a launch after real play does.
  const stateWritten = await waitFor(() => existsSync(join(stateDir, 'resist-ledger.json')), 30_000)
  cold.child.kill()
  await sleep(500)
  const warm = await launch(bin)
  const warmLanding = await landing(warm, log, stateDir)
  const movedSurfaces = moved(coldSurfaces, await surfaces(warm))
  const hit = warm.stderr.join('').includes('checkpoint: restored')
  warm.child.kill()
  return {
    cold: coldLanding,
    idle,
    polled: poll,
    modules,
    warm: { hit, movedSurfaces, stateWrittenBeforeWarm: stateWritten, ...warmLanding },
    diagnostics: { cold: diagnostics(cold), warm: diagnostics(warm) }
  }
}

/** Every numeric leaf as `phase.metric`, which is what the budget is keyed by. */
function flatten(rec: Record<string, unknown>, prefix = ''): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === 'number') out[prefix + k] = v
    else if (v && typeof v === 'object') Object.assign(out, flatten(v as Record<string, unknown>, `${prefix}${k}.`))
  }
  return out
}

/** Budget metrics that are noise at their size get an absolute floor before the % applies. */
// `warm.scanMs` is 0 on a hit; the floor lets a restore fold a few appended lines without failing,
// while a miss (a whole re-scan, seconds) still fails it by orders of magnitude.
const FLOOR: Record<string, number> = { 'warm.scanMs': 50, 'idle.cpuPct': 0.3, 'polled.cpuPct': 0.5, 'polled.p50Ms': 15, 'polled.p95Ms': 40 }
const GATED = /^(cold|warm)\.(scanMs|peakPrivateMb|livePrivateMb)$|^(idle|polled)\.|^modules\./

function gate(rec: Record<string, unknown>, tolerance: number): string[] {
  if (!existsSync(BUDGET)) return [`no budget at ${BUDGET}; run with --write-budget once`]
  const budget = JSON.parse(readFileSync(BUDGET, 'utf8')) as { metrics: Record<string, number> }
  const now = flatten(rec)
  const fails: string[] = []
  const warm = rec.warm as { hit: boolean; movedSurfaces: string[] }
  if (!warm.hit) fails.push('warm start missed its checkpoint after a simulated session')
  if (warm.movedSurfaces.length > 0) fails.push(`warm start answers differ from cold: ${warm.movedSurfaces.join(', ')}`)
  for (const [k, want] of Object.entries(budget.metrics)) {
    const got = now[k]
    if (got === undefined) continue
    // A module snapshot of a few hundred bytes may grow by a field without that being a regression.
    const slack = k.startsWith('modules.') ? 1 : 0
    const limit = Math.max(want * (1 + tolerance), want + slack, FLOOR[k] ?? 0)
    if (got > limit) fails.push(`${k}: ${got} over budget ${want} (+${Math.round(tolerance * 100)}% = ${limit.toFixed(2)})`)
  }
  return fails
}

async function main(): Promise<void> {
  const bin = arg('bin') ?? join(ROOT, 'engine', 'target', 'release', ENGINE_BIN_NAME)
  if (!existsSync(bin)) throw new Error(`no engine at ${bin}; run cargo build --release -p zengine first`)
  const { log, synthetic, cleanup } = prepareLog()
  const stateDir = mkdtempSync(join(tmpdir(), 'eqz-perf-state-'))
  try {
    const phases = await run(bin, log, stateDir)
    const rec = { label: arg('label') ?? (synthetic ? 'synthetic' : 'real-log'), at: new Date().toISOString(), synthetic, logBytes: statSync(log).size, ...phases }
    const out = arg('out') ?? join(tmpdir(), `eqz-perf-${rec.label}.json`)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, JSON.stringify(rec, null, 2) + '\n')
    console.log(JSON.stringify(rec, null, 2))
    console.log(`-> ${out}`)
    if (flag('write-budget')) {
      const metrics = Object.fromEntries(Object.entries(flatten(phases)).filter(([k]) => GATED.test(k)))
      writeFileSync(BUDGET, JSON.stringify({ $comment: 'npm run perf:bench budget (synthetic log). Lower is better; the gate allows +10%. Re-baseline with --write-budget, on purpose only.', measuredAt: rec.at, metrics }, null, 2) + '\n')
      console.log(`budget written to ${BUDGET}`)
    } else if (synthetic && !flag('no-gate')) {
      const fails = gate(phases, Number(arg('tolerance') ?? '0.10'))
      if (fails.length > 0) {
        console.error(`perf:bench FAILED:\n  ${fails.join('\n  ')}`)
        process.exitCode = 1
      } else console.log('perf:bench: within budget')
    }
  } finally {
    rmSync(stateDir, { recursive: true, force: true })
    if (cleanup) rmSync(cleanup, { recursive: true, force: true })
  }
}

main().then(() => process.exit(process.exitCode ?? 0)).catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})

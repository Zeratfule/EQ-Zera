// data/bundledJson.ts - THE BIG CORPORA, READ ON FIRST USE (perf plan M2, 2026-12-03).
//
// They used to be `import x from './items.json'`, which electron-vite inlines as a
// `JSON.parse("…")` string literal inside out/main/index.js: 16 of that file's 17.8 MB. V8 keeps a
// script's whole source alive for the life of the process, so every launch paid for the text AND
// for the parsed objects, and paid for the parse during startup whether or not the session ever
// opened an item, a quest or a mob card. Now each one is a file beside the bundle
// (`out/main/data/<name>.json`, emitted by electron.vite.config.ts from `bundledJsonFiles.ts`),
// read and parsed the first time something asks for it, and kept from then on. Same bytes, same
// objects: only the moment and the place they come from changed. `warmBundledJson` takes the
// first read off the first hover: the composition root calls it a few seconds after the main
// window shows.
//
// WHERE THE FILE IS depends on which code is running, and each case is decided by what is beside
// THIS module rather than guessed:
//   * the built app (`__dirname` is out/main, or out-e2e/main, inside the asar when packaged) has
//     `data/<name>.json` beside its bundle;
//   * the source tree (node:test, tsx scripts) runs this file from `src/main/data/`, where each
//     corpus sits at its committed path relative to it.
// Anything else is an error that names both places it looked.
//
// PURE OF ELECTRON on purpose: half the unit suite imports modules that read these corpora. The
// error sink is installed by the composition root (`setBundledJsonErrorSink`), the way
// `serveMirrors.ts` takes its log line.

import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { BUNDLED_JSON_FILES, bundledJsonFileName, type BundledJsonName } from './bundledJsonFiles'

const parsed = new Map<BundledJsonName, unknown>()

/** Where a failed read is reported, with the path it tried. Console until main installs logError. */
let errorSink: (message: string, err: unknown) => void = (message, err) => {
  // eslint-disable-next-line no-console -- the pre-install fallback; main replaces it at boot
  console.error(message, err)
}

/** Install the error sink (main passes `logError`). */
export function setBundledJsonErrorSink(sink: (message: string, err: unknown) => void): void {
  errorSink = sink
}

/** Where this corpus is on disk for the code that is running. See the header for the two cases. */
export function bundledJsonPath(name: BundledJsonName): string {
  const built = join(__dirname, bundledJsonFileName(name))
  if (existsSync(built)) return built
  if (basename(__dirname) === 'data') {
    const source = join(__dirname, BUNDLED_JSON_FILES[name])
    if (existsSync(source)) return source
  }
  throw new Error(`bundled data "${name}" not found: looked for ${built} and beside src/main/data`)
}

/**
 * The parsed corpus, read on the first call and shared by every caller after it. Callers cast to
 * their own shape exactly as they cast the old default import; nothing may mutate the result.
 * A failed read is reported with its path and rethrown: an absent corpus is a broken install, and
 * every caller already treats a throw from its lookup as "no answer".
 */
export function bundledJson(name: BundledJsonName): unknown {
  if (parsed.has(name)) return parsed.get(name)
  let path = `(unresolved ${name})`
  try {
    path = bundledJsonPath(name)
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
    parsed.set(name, value)
    return value
  } catch (err) {
    errorSink(`bundled data "${name}" could not be read from ${path}`, err)
    throw err
  }
}

/** Which corpora this process has parsed so far. */
export function bundledJsonLoaded(): BundledJsonName[] {
  return [...parsed.keys()]
}

/**
 * Parse these corpora ahead of need, ONE PER TURN of the event loop, so the first item hover or
 * mob lookup does not pay a 9 MB parse while the user waits. A failure is already reported by
 * `bundledJson` and is swallowed here: the real lookup will report it again if it happens.
 */
export function warmBundledJson(
  names: readonly BundledJsonName[],
  defer: (fn: () => void) => void = (fn) => {
    setImmediate(fn)
  }
): void {
  const queue = [...names]
  const next = (): void => {
    const name = queue.shift()
    if (name === undefined) return
    try {
      bundledJson(name)
    } catch {
      /* reported by bundledJson */
    }
    defer(next)
  }
  defer(next)
}

// ============================================================================
// engineStderr.ts - the engine lines a bug report needs, picked out of its stderr.
// ============================================================================
//
// THE REPORT (KnineDHP, 1.31.20, Dec 22): the Combat tab sat on "Reading log..." with a clean
// reinstall, and the errors.log they attached said only that the engine had refused a few requests.
// The engine had said WHY on stderr - a panic's code location, or "the ingest ... ended" - but stderr
// went to the console alone, which nobody outside a dev build ever sees. So the one sentence that
// would have pinned the bug never reached the file the person sent.
//
// This leaf turns the few stderr shapes that mean "a fold died" into FIXED TEXT for errors.log. It
// never forwards the engine's own words: the ingest lines quote the log's path (a user's home), and
// an I/O error's text is the OS's. What survives is a thread name, a source location (code, not
// data: the panic hook withholds the message for exactly this reason) and an OS error number.
//
// Pure, so `tests/engineStderr.test.mts` drives it without a process.

/** How many of these lines one session may write. A fold that dies on every respawn is one story. */
export const ENGINE_STDERR_RECORD_LIMIT = 8

/** The engine's diagnostic prefix (`zengine::spawn::DIAGNOSTIC_PREFIX`). */
const PREFIX = '[z-engine]'

/** A source location, cut to its last three segments: a dependency's absolute path names the build
 *  machine's home directory, and the crate-relative tail is the part that finds the code. */
function shortLocation(at: string): string {
  const m = /^(.*?):(\d+)(?::\d+)?$/.exec(at)
  if (m === null) return ''
  const parts = m[1].split(/[\\/]/).filter((p) => p.length > 0)
  return `${parts.slice(-3).join('/')}:${m[2]}`
}

/**
 * The errors.log line for one engine stderr line, or null when it is not one of the shapes that
 * mean a fold or a thread died.
 */
export function engineStderrRecord(line: string): string | null {
  const at = line.indexOf(PREFIX)
  const overflow = /thread '([\w-]{1,40})' has overflowed its stack/.exec(line)
  if (overflow !== null) return `engine: thread ${overflow[1]} overflowed its stack`
  if (at < 0) return null
  const body = line.slice(at + PREFIX.length).trim()

  const panic = /^thread ([\w-]{1,40}) panicked(?: at (\S+))? \(message withheld\)/.exec(body)
  if (panic !== null) {
    const where = panic[2] === undefined ? '' : shortLocation(panic[2])
    return `engine: thread ${panic[1]} panicked${where === '' ? '' : ` at ${where}`}`
  }
  if (body.startsWith('the ingest of ') && body.includes(' PANICKED')) {
    return 'engine: the log read panicked and the engine stopped reading the log'
  }
  if (body.startsWith('the ingest of ') && body.includes(' ended: ')) {
    const os = /\(os error (\d+)\)\s*$/.exec(body)
    return `engine: the log read ended on an error${os === null ? '' : ` (os error ${os[1]})`}`
  }
  if (body.startsWith('an ingest thread could not be started')) {
    return 'engine: the log read could not be started'
  }
  return null
}

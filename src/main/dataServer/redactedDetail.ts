// redactedDetail.ts — a launch failure's `detail`, as everything downstream may carry it.
//
// The detail is the engine's last stderr line (or an OS error) and it rides a person's card and the
// error-store message (the v1.31.0 combat review). An engine line can name a path, and a Rust panic
// quotes the string it failed on - a log line - so the supervisor puts every detail through the
// report redactor before anything else sees it: paths, quoted spans (backticks included) and long
// numbers become placeholders. Empty after redaction reads as no detail at all. A file of its own
// because `supervisor.ts` sits at the 400-line ceiling and `engineProtocol.ts` is import-free.

import { redactMessage } from '../../shared/errorReport'

export function redactedDetail(detail: string | null): string | null {
  if (detail === null) return null
  const said = redactMessage(detail)
  return said === '' ? null : said
}

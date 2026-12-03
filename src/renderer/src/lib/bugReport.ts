// lib/bugReport.ts — "Send a bug report", reachable from inside any view.
//
// The feedback dialog lives at the app shell (`App.tsx useFeedbackDialog`), and until the combat
// meter learned to say it had stopped working (the v1.31.0 "only the combat side spins" report) the
// only things that opened it pre-filled were the shell's own bands. A view deep in the tree now
// needs the same opener, and threading a prop through `ViewContent` into components that sit at the
// 100-line function ceiling would be the expensive way to say "the shell's report button". So the
// shell provides it once (`MainColumn.tsx`, which already holds it for the engine banner) and a
// view asks for it. Null outside the shell: a window with no feedback dialog draws no button.

import { createContext, useContext } from 'react'

/** Open the feedback dialog as a bug report, seeded with a description. */
export type ReportBug = (prefill: { readonly type: 'bug'; readonly description: string }) => void

export const BugReportContext = createContext<ReportBug | null>(null)

export function useReportBug(): ReportBug | null {
  return useContext(BugReportContext)
}

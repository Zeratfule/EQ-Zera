// ============================================================================
// CombatUnavailablePanel — the meter's state when waiting will not produce a meter.
// ============================================================================
//
// THE REPORT (v1.31.0, no log attached): "After Zera launches and reads my logs it just spins on
// reading logs over and over. Its only for the combat side everything else seems like its
// working." The combat surfaces had ONE state for "no meter" and it was the loading one, so every
// way the combat read can fail for good - the engine's combat fold stopping, the engine dying and
// restarting mid-read, a combat answer that never comes back - drew "Reading log…" for the rest of
// the session.
//
// So this is the second state, and both the Combat tab and the Overview's NOW row draw it in place
// of their loading panels. Two causes, two treatments:
//
//   * THE METER ITSELF FAILED (`CombatSnapshot.unavailable`, decided in main): said here, with the
//     report button, because nothing else on screen explains it.
//   * THE WHOLE ENGINE IS DOWN OR RESTARTING (the shell's launch banner has a card up): pointed at
//     rather than repeated. The banner already carries the explanation and both buttons, and a
//     second report button here would be a second way to file the same bug.

import type { JSX } from 'react'
import { Button, Paper, Stack, Typography } from '@mui/material'
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline'
import type { CombatSnapshot, CombatUnavailable } from '../../../../shared/combat'
import { combatReportPrefill, combatUnavailableWords } from '../../../../shared/combatUnavailable'
import { useEngineLaunch } from '../../lib/engineLaunchHud'
import { useReportBug, type ReportBug } from '../../lib/bugReport'
import { COMBAT_FETCH_FAILED } from './combatFetchHealth'

/** Why there is no meter, when it is not "still loading". */
export type CombatNoMeter =
  | { readonly kind: 'meter'; readonly unavailable: CombatUnavailable }
  | { readonly kind: 'engine' }

/**
 * The second state, or null while the honest answer is still "loading". Asked only while the
 * snapshot is `hydrating` (or absent): a meter that is drawing has nothing to apologise for.
 * `fetchFailed` is `useCombat`'s run of rejected requests, which leaves the snapshot null.
 */
export function useCombatNoMeter(snap: CombatSnapshot | null, fetchFailed = false): CombatNoMeter | null {
  const { say } = useEngineLaunch()
  if (snap !== null && !snap.hydrating && !fetchFailed) return null
  if (fetchFailed) return { kind: 'meter', unavailable: COMBAT_FETCH_FAILED }
  if (snap?.unavailable !== undefined) return { kind: 'meter', unavailable: snap.unavailable }
  // A RESTART card is not "cannot read your log": the engine does read it, keeps being replaced,
  // and the banner shows the catch-up bar beside its card. Loading is the true word there.
  if (say.fault !== null && say.fault.kind !== 'restarting') return { kind: 'engine' }
  return null
}

export function CombatUnavailablePanel({
  noMeter,
  testId
}: {
  noMeter: CombatNoMeter
  testId: string
}): JSX.Element {
  // The shell's report opener (lib/bugReport.ts). Null outside the shell, and the button with it.
  const onReport = useReportBug()
  return (
    <Paper
      variant="outlined"
      data-testid={testId}
      sx={{ p: 1.5, flexGrow: 1, minHeight: 0, minWidth: 0 }}
    >
      <Stack direction="row" spacing={1.5} alignItems="flex-start">
        <ErrorOutlineIcon color="warning" fontSize="small" sx={{ mt: 0.25 }} />
        {noMeter.kind === 'engine' ? (
          <EngineDown />
        ) : (
          <MeterDown unavailable={noMeter.unavailable} onReport={onReport} />
        )}
      </Stack>
    </Paper>
  )
}

function EngineDown(): JSX.Element {
  return (
    <Stack spacing={0.5} sx={{ minWidth: 0 }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
        Combat data is unavailable
      </Typography>
      <Typography variant="body2" color="text.secondary">
        EQ Zera cannot read your log right now. The message at the top of the window says why, and
        how to report it.
      </Typography>
    </Stack>
  )
}

function MeterDown({
  unavailable,
  onReport
}: {
  unavailable: CombatUnavailable
  onReport: ReportBug | null
}): JSX.Element {
  const words = combatUnavailableWords(unavailable)
  return (
    <Stack spacing={0.5} sx={{ minWidth: 0 }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 700 }} data-testid="combat-unavailable-headline">
        {words.headline}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {words.body}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-word' }}>
        What happened: {unavailable.detail}
      </Typography>
      {onReport !== null && (
        <Stack direction="row" sx={{ mt: 0.5 }}>
          <Button
            size="small"
            variant="outlined"
            data-testid="combat-unavailable-report"
            onClick={() => {
              onReport({ type: 'bug', description: combatReportPrefill(unavailable) })
            }}
          >
            Send a bug report
          </Button>
        </Stack>
      )}
    </Stack>
  )
}

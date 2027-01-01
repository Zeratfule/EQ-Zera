// CombinedLogsSetting - Preferences -> Game -> "Combine character logs" (shared/combinedLogs.ts).
//
// One switch per other log in the EverQuest folder. Turning one on reads it together with the log
// picked in the title bar, as that character. Main owns the setting and restarts the read; this card
// draws main's reply. It paints nothing until that first reply, so a switch is never shown wrong.
//
// ONE BORDER: PreferencesView wraps each item in an outlined Paper, so this renders bare Stacks.

import { type JSX, useEffect, useState } from 'react'
import { FormControlLabel, Stack, Switch, Typography } from '@mui/material'
import type { CombinedLogRow, CombinedLogsView } from '@shared/combinedLogs'
import type { CharacterRef } from '@shared/types'
import { formatDate } from '../../lib/formatDate'

const named = (c: CharacterRef): string => `${c.name} · ${c.server}`

function LogSwitch({ row, busy, onChange }: { row: CombinedLogRow; busy: boolean; onChange: (on: boolean) => void }): JSX.Element {
  return (
    <FormControlLabel
      data-testid="combined-log"
      data-log={named(row.log)}
      control={<Switch size="small" checked={row.on} disabled={busy} onChange={(_e, on) => onChange(on)} />}
      label={
        <>
          <Typography variant="body2" component="span">
            {named(row.log)}
          </Typography>
          {row.log.lastPlayed !== undefined && (
            <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
              last played {formatDate(row.log.lastPlayed)}
            </Typography>
          )}
        </>
      }
    />
  )
}

export function CombinedLogsSetting(): JSX.Element | null {
  const [view, setView] = useState<CombinedLogsView | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const load = (): void => void window.eq.getCombinedLogs().then(setView)
    load()
    const offCharacter = window.eq.onCharacter(load)
    const offFolder = window.eq.onEqConfigChanged(load)
    return () => {
      offCharacter()
      offFolder()
    }
  }, [])

  if (view === null) return null
  const { into, rows } = view
  if (into === null || rows.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" data-testid="combined-logs-none">
        EQ Zera needs at least two character logs in your EverQuest folder to combine them.
      </Typography>
    )
  }
  const change = (log: CharacterRef, on: boolean): void => {
    setBusy(true)
    void window.eq
      .setCombinedLog(log.logPath, on)
      .then(setView)
      .finally(() => setBusy(false))
  }
  return (
    <Stack spacing={1.5} data-testid="combined-logs">
      <Typography variant="body2">
        Play one character under an alias? Turn on its log and EQ Zera reads it together with{' '}
        <strong>{named(into)}</strong>, so loot, kills, quests, AAs and damage from both are in one place.
      </Typography>
      <Stack>
        {rows.map((row) => (
          <LogSwitch key={row.log.logPath} row={row} busy={busy} onChange={(on) => change(row.log, on)} />
        ))}
      </Stack>
      <Typography variant="caption" color="text.secondary">
        Changing this reads the logs again, which can take a couple of minutes for big ones. Your log files are
        not changed. A different character&apos;s log mixes in their levels and loot too. Inventory and
        achievements exports still come from {into.name} only.
      </Typography>
    </Stack>
  )
}

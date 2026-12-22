// QuestCompleteControl — the quest page's completed-quests button (EQ Zera 1.31.19).
//
// One button, two readings: "Mark complete" when the record does not have the quest, and
// "Completed <date>" when it does (from the log's turn-in or the player's own mark). Clicking a
// completed one un-marks it, and the record keeps that un-mark so the log does not put it back
// (shared/questCompletions.ts). Disabled until the record has been read: an edit before then would
// overwrite it (useQuestCompletions.ts).

import type { JSX } from 'react'
import { Button, Tooltip } from '@mui/material'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import { completionOf } from '../../../../shared/questCompletions'
import { formatDate } from '../../lib/formatDate'
import { useQuestCompletions } from './useQuestCompletions'

export function QuestCompleteControl({ page }: { page: string }): JSX.Element {
  const [list, api] = useQuestCompletions()
  const row = completionOf(list, page)
  const done = row !== undefined && row.cleared !== true
  if (!done) {
    return (
      <Button size="small" variant="outlined" color="success" disabled={!api.ready} onClick={() => api.mark(page)} data-testid="quest-mark-complete">
        Mark complete
      </Button>
    )
  }
  const when = row.doneAt === undefined ? '' : ` ${formatDate(row.doneAt)}`
  const how = row.by === 'log' ? 'Recorded from your log (the last turn-in to the giver).' : 'Marked complete by you.'
  return (
    <Tooltip title={`${how} Click to un-mark it.`}>
      <span>
        <Button
          size="small"
          variant="contained"
          color="success"
          startIcon={<CheckCircleIcon />}
          disabled={!api.ready}
          onClick={() => api.unmark(page)}
          data-testid="quest-completed"
          data-by={row.by}
        >
          {`Completed${when}`}
        </Button>
      </span>
    </Tooltip>
  )
}

// PacePanel — "Where you leveled fastest": the player's own zones for the guide's level band,
// ranked by measured levels per hour of active play (shared/levelingGuide/pace.ts). The honesty
// rules are the Leveling tab's (rangeStatsRows.ts): levels of progress, never XP; a rate the log
// did not state prints as a dash; experience lines with no percentage are counted out loud.

import type { JSX } from 'react'
import { Chip, Paper, Stack, Typography } from '@mui/material'
import type { PaceRow } from '@shared/levelingGuide/pace'
import { spotById } from '@shared/levelingGuide/spots'
import { formatLevelRate } from '../../lib/formatRate'
import { fmtDuration } from '../leveling/levelChartGeometry'
import { NONE } from '../leveling/rangeStatsRows'

function PaceLine({ row }: { row: PaceRow }): JSX.Element {
  const spot = row.spotId !== null ? spotById(row.spotId) : undefined
  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{ alignItems: 'center', flexWrap: 'wrap', py: 0.5, borderBottom: 1, borderColor: 'divider' }}
      useFlexGap
      data-testid="levelguide-pace-row"
      data-zone={row.zone}
      data-spot={row.spotId ?? ''}
    >
      <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 160 }}>
        {row.zone}
      </Typography>
      <Typography variant="body2" data-testid="levelguide-pace-rate">
        {row.levelsPerHourActive === null ? NONE : formatLevelRate(row.levelsPerHourActive)}
      </Typography>
      {/* Every line unstated: the levels gained are unknown, not zero (rangeStatsRows rule 1). */}
      <Typography variant="caption" color="text.secondary">
        {row.expUnstated < row.expSamples
          ? `${row.levelEquiv.toFixed(2)} levels in ${fmtDuration(row.activeMs)} active`
          : `${fmtDuration(row.activeMs)} active`}
      </Typography>
      {row.expUnstated > 0 && (
        <Typography variant="caption" color="text.secondary">
          {`${String(row.expUnstated)} of ${String(row.expSamples)} experience lines stated no percent`}
        </Typography>
      )}
      {row.trios.length > 0 && (
        <Chip size="small" variant="outlined" label={`${row.trios.join(', ')}${row.trioInferred ? ' (inferred)' : ''}`} />
      )}
      {spot && <Chip size="small" color="primary" variant="outlined" label={`community spot: ${spot.label}`} />}
    </Stack>
  )
}

export default function PacePanel({ rows, band }: { rows: readonly PaceRow[]; band: { lo: number; hi: number } }): JSX.Element {
  const range = band.lo === band.hi ? `level ${String(band.lo)}` : `levels ${String(band.lo)}-${String(band.hi)}`
  return (
    <Paper variant="outlined" sx={{ p: 2 }} data-testid="levelguide-pace">
      <Typography variant="subtitle2">Where you leveled fastest</Typography>
      <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
        {`Your own pace at ${range}, from your log: levels of progress per hour of active play.`}
      </Typography>
      {rows.length === 0 ? (
        <Typography variant="body2" color="text.secondary" data-testid="levelguide-pace-empty">
          {`No experience lines at ${range} in this log yet.`}
        </Typography>
      ) : (
        rows.map((row) => <PaceLine key={row.zone} row={row} />)
      )}
    </Paper>
  )
}

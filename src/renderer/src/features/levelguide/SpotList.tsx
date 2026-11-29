// SpotList — the ranked community spots. One card per spot: name and band, the reported ZEM, how
// many sources agree, the player's own measured pace there when the log has one, why it is fast,
// the "fits / watch" line for this trio, where sources disagree, and the sources themselves.

import type { JSX } from 'react'
import { Alert, Chip, Paper, Stack, Typography } from '@mui/material'
import type { RankedSpot } from '@shared/levelingGuide/rank'
import { spotZemPercent } from '@shared/levelingGuide/spots'
import type { PaceRow } from '@shared/levelingGuide/pace'
import type { Confidence, SpotMode } from '@shared/levelingGuide/types'
import { formatLevelRate } from '../../lib/formatRate'
import SourceLinks from './SourceLinks'

const MODE_LABEL: Record<SpotMode, string> = { solo: 'solo', group: 'group', both: 'solo or group' }

const CONFIDENCE_LABEL: Record<Confidence, string> = {
  strong: 'strong agreement',
  moderate: 'some agreement',
  thin: 'thin evidence'
}

const CONFIDENCE_COLOR: Record<Confidence, 'success' | 'info' | 'default'> = {
  strong: 'success',
  moderate: 'info',
  thin: 'default'
}

function Header({ r, measured }: { r: RankedSpot; measured: PaceRow | undefined }): JSX.Element {
  const { spot } = r
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
      <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
        {spot.label}
      </Typography>
      {spot.label !== spot.zone && (
        <Typography variant="caption" color="text.secondary">
          {spot.zone}
        </Typography>
      )}
      <Chip size="small" label={`Levels ${String(spot.lo)}-${String(spot.hi)}`} />
      <Chip size="small" variant="outlined" label={MODE_LABEL[spot.mode]} />
      <Chip
        size="small"
        variant="outlined"
        label={spot.zem === null ? 'no ZEM reported' : `ZEM ${String(spotZemPercent(spot))}% reported`}
        data-testid="levelguide-spot-zem"
      />
      <Chip size="small" color={CONFIDENCE_COLOR[r.confidence]} label={CONFIDENCE_LABEL[r.confidence]} />
      {measured?.levelsPerHourActive != null && (
        <Chip
          size="small"
          color="primary"
          label={`You measured ${formatLevelRate(measured.levelsPerHourActive)}`}
          data-testid="levelguide-spot-measured"
        />
      )}
    </Stack>
  )
}

function SpotCard({ r, measured }: { r: RankedSpot; measured: PaceRow | undefined }): JSX.Element {
  const { spot } = r
  return (
    <Paper
      variant="outlined"
      sx={{ p: 1.5, opacity: r.fit === 'near' ? 0.8 : 1 }}
      data-testid="levelguide-spot"
      data-spot={spot.id}
      data-fit={r.fit}
      data-measured={measured ? '1' : '0'}
    >
      <Stack spacing={0.5}>
        <Header r={r} measured={measured} />
        <Typography variant="body2">{spot.why}</Typography>
        {r.line !== '' && (
          <Typography variant="body2" color={r.gaps.length > 0 ? 'warning.main' : 'text.primary'} data-testid="levelguide-spot-line">
            {r.line}
          </Typography>
        )}
        {spot.watch && (
          <Typography variant="body2" color="text.secondary">
            {spot.watch}
          </Typography>
        )}
        {spot.disagreements && (
          <Typography variant="caption" color="text.secondary" data-testid="levelguide-spot-disagree">
            {`Sources disagree: ${spot.disagreements}`}
          </Typography>
        )}
        <SourceLinks sources={spot.sources} testId="levelguide-spot-sources" />
        <Typography variant="caption" color="text.disabled">{`Checked ${spot.lastVerified}`}</Typography>
      </Stack>
    </Paper>
  )
}

export default function SpotList(p: {
  spots: readonly RankedSpot[]
  measured: ReadonlyMap<string, PaceRow>
  contest: string | null
  level: number
}): JSX.Element {
  if (p.spots.length === 0) {
    return (
      <Typography color="text.secondary" data-testid="levelguide-empty">
        {`No community spot covers level ${String(p.level)} yet.`}
      </Typography>
    )
  }
  return (
    <Stack spacing={1.5} data-testid="levelguide-spots">
      {p.contest && (
        <Alert severity="info" data-testid="levelguide-contest">
          {p.contest}
        </Alert>
      )}
      {p.spots.map((r) => (
        <SpotCard key={r.spot.id} r={r} measured={p.measured.get(r.spot.id)} />
      ))}
    </Stack>
  )
}

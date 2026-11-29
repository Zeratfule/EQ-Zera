// TravelSteps - the turn-by-turn list. Each step names the zone, says what to do, shows its
// estimated time, and opens that zone in the Maps tab with the exit marked.

import type { JSX } from 'react'
import { Button, Chip, Link, Paper, Stack, Typography } from '@mui/material'
import { durationText, type RouteStep } from '../../../../shared/travel/steps'
import { dungeonWarning, levelText, type LevelBand } from '../../../../shared/travel/zonePicks'
import type { TravelSource } from '../../../../shared/travel/types'
import type { MapAnchor } from '../maps/mapTarget'

const CONFIDENCE_LABEL = { high: 'confirmed', medium: 'likely', low: 'unconfirmed' } as const

function Sources({ sources }: { sources: readonly TravelSource[] }): JSX.Element {
  return (
    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'baseline' }} data-testid="travel-sources">
      <Typography variant="caption" color="text.secondary">
        Sources:
      </Typography>
      {sources.map((s) =>
        s.url !== undefined ? (
          <Link key={s.url} href={s.url} target="_blank" rel="noreferrer" variant="caption">
            {s.label}
          </Link>
        ) : (
          <Typography key={s.label} variant="caption" color="text.secondary">
            {s.label}
          </Typography>
        )
      )}
    </Stack>
  )
}

function StepRow({
  step,
  levels,
  warning,
  onOpenMap
}: {
  step: RouteStep
  levels: string | null
  /** the dungeon warning, for a step that runs through one */
  warning: string | null
  onOpenMap: (a: MapAnchor) => void
}): JSX.Element {
  const openMap = (): void =>
    onOpenMap({ zone: step.zone, label: `Step ${String(step.n)}: to ${step.toName}`, ...(step.loc ? { loc: step.loc } : {}) })
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }} data-testid="travel-step">
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography variant="subtitle2">{`Zone ${String(step.n)}: ${step.zoneName}`}</Typography>
        {levels !== null && <Chip size="small" variant="outlined" label={levels} data-testid="travel-step-levels" />}
        {step.confidence !== null && <Chip size="small" label={CONFIDENCE_LABEL[step.confidence]} data-testid="travel-step-confidence" />}
        <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto' }} data-testid="travel-step-time">
          {`about ${durationText(step.sec)}`}
        </Typography>
        <Button size="small" onClick={openMap} data-testid="travel-step-map">
          Map
        </Button>
      </Stack>
      <Typography variant="body2" data-testid="travel-step-text">
        {step.text}
      </Typography>
      {warning !== null && (
        <Typography variant="caption" color="warning.main" component="div" data-testid="travel-step-dungeon">
          {warning}
        </Typography>
      )}
      {step.notes.map((n) => (
        <Typography key={n} variant="caption" color="text.secondary" component="div">
          {n}
        </Typography>
      ))}
      {step.cited && step.sources.length > 0 && <Sources sources={step.sources} />}
    </Paper>
  )
}

export default function TravelSteps({
  steps,
  bands,
  showLevels,
  onOpenMap
}: {
  steps: RouteStep[]
  bands: ReadonlyMap<string, LevelBand>
  showLevels: boolean
  onOpenMap: (a: MapAnchor) => void
}): JSX.Element {
  return (
    <Stack spacing={1} data-testid="travel-steps">
      {steps.map((s) => (
        <StepRow
          key={s.n}
          step={s}
          levels={showLevels ? levelText(bands.get(s.zone)) : null}
          warning={s.dungeon ? dungeonWarning(bands.get(s.zone)) : null}
          onOpenMap={onOpenMap}
        />
      ))}
    </Stack>
  )
}

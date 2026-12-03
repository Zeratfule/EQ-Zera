// THE TRAVEL TAB (EQ Zera): "how do I get from here to there, fastest, without anybody porting me?"
//
// Pick a From (it follows the zone the log last put you in) and a To; the route is the shared
// Dijkstra (shared/travel/route.ts) over the ProjectEQ zone lines plus EQ Legends' translocators,
// boats and new zones (shared/travel/eqlEdges.ts). Each step says what to do and where, in /loc
// order, with an estimated time, and opens that zone in the Maps tab with the exit marked.

import { type JSX, useMemo } from 'react'
import { Alert, Paper, Stack, Typography } from '@mui/material'
import { closedZone, zoneName } from '../../../../shared/travel/graph'
import { durationText, ESTIMATE_NOTE, LOC_ORDER_NOTE } from '../../../../shared/travel/steps'
import type { RouteResult } from '../../../../shared/travel/route'
import type { MapAnchor } from '../maps/mapTarget'
import TravelOptionsRow from './TravelOptionsRow'
import TravelPickers from './TravelPickers'
import TravelSteps from './TravelSteps'
import { levelBands, useTravel } from './useTravel'

function Problem({ result, nowMs }: { result: RouteResult; nowMs: number }): JSX.Element | null {
  if (result.ok) return null
  if (result.reason === 'same') return <Alert severity="info">You are already there.</Alert>
  if (result.reason === 'closed') {
    const why = closedZone(result.zone ?? '', nowMs)?.reason ?? ''
    return (
      <Alert severity="warning" data-testid="travel-closed">
        {`${zoneName(result.zone ?? '')} is not open. ${why}`}
      </Alert>
    )
  }
  return (
    <Alert severity="warning" data-testid="travel-unreachable">
      {result.requires !== undefined
        ? `The way in needs ${result.requires}. If you have done it, turn on "I have done the quests for locked doors".`
        : 'No way there on foot, by boat or by translocator with these options.'}
    </Alert>
  )
}

function Summary({ result }: { result: RouteResult }): JSX.Element | null {
  if (!result.ok) return null
  const zones = result.zones.length - 1
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }} data-testid="travel-summary">
      <Typography variant="subtitle1" data-testid="travel-total">{`About ${durationText(result.totalSec)} in total, ${String(zones)} zone ${zones === 1 ? 'change' : 'changes'}`}</Typography>
      <Typography variant="caption" color="text.secondary" component="div">
        {ESTIMATE_NOTE}
      </Typography>
      <Typography variant="caption" color="text.secondary" component="div">
        {LOC_ORDER_NOTE}
      </Typography>
    </Paper>
  )
}

export default function TravelView({ onOpenMap }: { onOpenMap: (a: MapAnchor) => void }): JSX.Element {
  const state = useTravel()
  const { options, result, steps, picks, setOptions, nowMs } = state
  const bands = useMemo(() => levelBands(), [])
  return (
    <Stack spacing={2} data-testid="travel-view">
      <Typography variant="h6">Travel</Typography>
      <TravelPickers state={state} />
      <TravelOptionsRow options={options} picks={picks} nowMs={nowMs} onChange={setOptions} />
      {result === null ? (
        <Typography variant="body2" color="text.secondary" data-testid="travel-empty">
          Pick where you are going.
        </Typography>
      ) : (
        <>
          <Problem result={result} nowMs={nowMs} />
          <Summary result={result} />
          <TravelSteps steps={steps} bands={bands} showLevels={options.showLevels} onOpenMap={onOpenMap} />
        </>
      )}
    </Stack>
  )
}

/** The App.tsx mount, in the `QuestsBranch` idiom. */
export function TravelBranch({ view, viewKey, onOpenMap }: { view: string; viewKey: string; onOpenMap: (a: MapAnchor) => void }): JSX.Element | null {
  return view === 'travel' ? <TravelView key={viewKey} onOpenMap={onOpenMap} /> : null
}

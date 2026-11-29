// levelguide/LevelGuideView.tsx — THE LEVEL GUIDE TAB: where to level next for your level, your
// class trio, your gear and whether you play solo or grouped.
//
// WHY ITS OWN TAB AND NOT A LEVELING PANEL. The Leveling tab is one scope over your own log - every
// number on it follows the timeslice and the chart drag. This tab is a planner: its level and trio
// are inputs the player can change to ask about a level they are not at yet, and most of what it
// shows is curated community knowledge that no scope applies to. Its one log-derived panel, "Where
// you leveled fastest", is computed by the same range query the Leveling tab's zone table uses
// (shared/levelingGuide/pace.ts), so the two tabs cannot disagree about a rate.
//
// Layout: the inputs, the Kunark note when it applies, the trio read, then two columns at `lg` -
// the ranked spots on the left, your own pace and the mechanics on the right. The app shell is the
// one scroller.

import { type JSX, useMemo } from 'react'
import { Alert, Paper, Stack, Typography } from '@mui/material'
import { kunarkApplies, kunarkNote } from '@shared/levelingGuide/advice'
import { measuredBySpot, paceBand, paceRows } from '@shared/levelingGuide/pace'
import { rankSpots, type GuideRanking } from '@shared/levelingGuide/rank'
import { coverageText, unknownSlotsText } from '@shared/levelingGuide/roles'
import { contestedNote } from '@shared/levelingGuide/spots'
import { comboSource } from '../leveling/comboAdapter'
import GuideInputs from './GuideInputs'
import MechanicsPanel from './MechanicsPanel'
import PacePanel from './PacePanel'
import SpotList from './SpotList'
import { useGuideInputs } from './useGuideInputs'

function TrioRead({ ranking }: { ranking: GuideRanking }): JSX.Element {
  const { coverage, archetype } = ranking
  const unknown = coverage.unknownSlots > 0 ? ` ${unknownSlotsText(coverage.unknownSlots)}.` : ''
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }} data-testid="levelguide-trio">
      <Typography variant="body2">{`Your trio brings: ${coverageText(coverage)}.${unknown}`}</Typography>
      {archetype && (
        <Typography variant="body2" color="text.secondary" data-testid="levelguide-archetype">
          {`Reads as ${archetype.label.toLowerCase()}. ${archetype.note}`}
        </Typography>
      )}
    </Paper>
  )
}

export default function LevelGuideView(): JSX.Element {
  const inputs = useGuideInputs()
  const { level, trio, prefs, prog, intervals } = inputs
  const ranking = useMemo(() => rankSpots({ level, trio, gear: prefs.gear, mode: prefs.mode }), [level, trio, prefs])
  const band = useMemo(() => paceBand(level), [level])
  const combo = useMemo(() => comboSource(intervals), [intervals])
  const pace = useMemo(() => paceRows({ snap: prog, band, combo }), [prog, band, combo])
  const measured = useMemo(() => measuredBySpot(pace), [pace])
  const contest = useMemo(() => contestedNote(ranking.spots.map((r) => r.spot.id)), [ranking])

  return (
    <Stack spacing={2} data-testid="levelguide-view">
      <GuideInputs inputs={inputs} />
      {kunarkApplies(level) && (
        <Alert severity="warning" data-testid="levelguide-kunark">
          {kunarkNote(Date.now())}
        </Alert>
      )}
      <TrioRead ranking={ranking} />
      <Stack direction={{ xs: 'column', lg: 'row' }} spacing={2} sx={{ alignItems: { xs: 'stretch', lg: 'flex-start' } }}>
        <Stack spacing={1} sx={{ flex: { xs: '0 0 auto', lg: 3 }, minWidth: 0 }}>
          <Typography variant="subtitle2">{`Community spots for level ${String(level)}`}</Typography>
          <Typography variant="caption" color="text.secondary">
            Ranked for your trio: camps you can run as you are come first, by reported ZEM and how many sources agree.
            No one has published measured XP per hour, so the only rates here are your own.
          </Typography>
          <SpotList spots={ranking.spots} measured={measured} contest={contest} level={level} />
        </Stack>
        <Stack spacing={2} sx={{ flex: { xs: '0 0 auto', lg: 2 }, minWidth: 0 }}>
          <PacePanel rows={pace} band={band} />
          <MechanicsPanel />
        </Stack>
      </Stack>
    </Stack>
  )
}

// CompletedQuests — the Quests tab's COMPLETED view (EQ Zera 1.31.19), for the completionists.
//
// The headline ("212 of 919 quests"), the same count per expansion, the Plane of Sky and the epics,
// then the catalog filtered to what you have done (newest first) or what you have not. The record
// is `useQuestCompletions` (the log's turn-ins plus the player's own marks); the Sky count reads the
// Sky tab's own turn-in ledger, and the epic count reads the record over the class epic guides.

import { type JSX, useEffect, useMemo, useState } from 'react'
import { Box, Chip, LinearProgress, MenuItem, Paper, Select, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import type { ProgressState, QuestEntry } from '@shared/types'
import { ERA_LABEL, type Era } from '../../../../shared/planner/era'
import { getPoskyData } from '../../data'
import { formatDate } from '../../lib/formatDate'
import { questKey } from '../posky/keys'
import { classTally, completedRows, completionSummary, doneIndex, zoneTallies, type DoneFilter, type EraFilter, type Tally } from './completedQuestStats'
import { epicGuides } from './epicGuides'
import { QUEST_CATALOG, QUEST_ZONES } from './questSearch'
import { useQuestCompletions } from './useQuestCompletions'

/** Past this the answer is a narrower filter, not a longer scroll (the browse list's rule). */
const LIST_CAP = 300

const eraName = (e: Era | 'unknown'): string => (e === 'unknown' ? 'Unknown' : ERA_LABEL[e])
const frac = (t: Tally): string => `${String(t.done)}/${String(t.total)}`

/** Plane of Sky: quests with at least one turn-in on this character's ledger. */
function useSkyTally(): Tally {
  const [progress, setProgress] = useState<ProgressState | null>(null)
  useEffect(() => {
    void window.eq.getProgress().then(setProgress)
    const off = window.eq.onProgress(setProgress)
    const offChar = window.eq.onCharacter(() => void window.eq.getProgress().then(setProgress))
    return () => {
      off()
      offChar()
    }
  }, [])
  return useMemo(() => {
    const quests = getPoskyData().quests
    const turnIns = progress?.questTurnIns ?? {}
    const legacy = new Set(progress?.completedQuests ?? [])
    let done = 0
    for (const q of quests) {
      const key = questKey(q)
      if ((turnIns[key]?.length ?? 0) > 0 || legacy.has(key)) done++
    }
    return { done, total: quests.length }
  }, [progress])
}

function Summary({ classes }: { classes: readonly string[] }): JSX.Element {
  const [record] = useQuestCompletions()
  const done = useMemo(() => doneIndex(record), [record])
  const sum = useMemo(() => completionSummary(QUEST_CATALOG, done), [done])
  const sky = useSkyTally()
  const epics = useMemo(() => {
    const pages: QuestEntry[] = []
    for (const r of epicGuides(QUEST_CATALOG, classes)) if (r.quest) pages.push(r.quest)
    return classTally(pages, done, [])
  }, [classes, done])
  const pct = sum.overall.total === 0 ? 0 : (100 * sum.overall.done) / sum.overall.total
  return (
    <Paper variant="outlined" sx={{ p: 1.25, flexShrink: 0 }} data-testid="quests-completed-summary">
      <Stack direction="row" spacing={1} alignItems="baseline">
        <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
          {`Completed ${String(sum.overall.done)} of ${String(sum.overall.total)} quests`}
        </Typography>
        <Typography variant="caption" color="text.secondary">{`${pct.toFixed(1)}%`}</Typography>
      </Stack>
      <LinearProgress variant="determinate" value={pct} color="success" sx={{ my: 0.75, height: 6, borderRadius: 3 }} />
      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
        {sum.byEra.map(({ era, tally }) => (
          <Chip key={era} size="small" variant="outlined" label={`${eraName(era)} ${frac(tally)}`} data-testid="quests-completed-era" />
        ))}
        <Chip size="small" variant="outlined" color="primary" label={`Plane of Sky ${frac(sky)}`} />
        <Chip size="small" variant="outlined" color="primary" label={`Epics ${frac(epics)}`} />
      </Stack>
    </Paper>
  )
}

function Filters({
  done,
  setDone,
  era,
  setEra,
  zone,
  setZone,
  classes,
  myClasses,
  toggleMyClasses
}: {
  done: DoneFilter
  setDone: (d: DoneFilter) => void
  era: EraFilter
  setEra: (e: EraFilter) => void
  zone: string
  setZone: (z: string) => void
  classes: readonly string[]
  myClasses: boolean
  toggleMyClasses: () => void
}): JSX.Element {
  const [record] = useQuestCompletions()
  const index = useMemo(() => doneIndex(record), [record])
  const zones = useMemo(() => zoneTallies(QUEST_CATALOG, index), [index])
  const mine = useMemo(() => classTally(QUEST_CATALOG, index, classes), [index, classes])
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
      <ToggleButtonGroup size="small" exclusive value={done} onChange={(_e, v: DoneFilter | null) => v && setDone(v)}>
        <ToggleButton value="done" data-testid="quests-completed-done">Completed</ToggleButton>
        <ToggleButton value="todo" data-testid="quests-completed-todo">Not yet</ToggleButton>
        <ToggleButton value="all">All</ToggleButton>
      </ToggleButtonGroup>
      <Select size="small" displayEmpty value={era} onChange={(e) => setEra(e.target.value as EraFilter)} sx={{ minWidth: 150 }} data-testid="quests-completed-era-filter">
        <MenuItem value="">Any expansion</MenuItem>
        {(['classic', 'kunark', 'velious', 'luclin', 'unknown'] as const).map((e) => (
          <MenuItem key={e} value={e}>
            {eraName(e)}
          </MenuItem>
        ))}
      </Select>
      <Select size="small" displayEmpty value={zone} onChange={(e) => setZone(e.target.value)} sx={{ minWidth: 200 }}>
        <MenuItem value="">Any start zone</MenuItem>
        {QUEST_ZONES.map((z) => (
          <MenuItem key={z.zone} value={z.zone}>
            {`${z.zone} · ${frac(zones.get(z.zone) ?? { done: 0, total: z.count })}`}
          </MenuItem>
        ))}
      </Select>
      {classes.length > 0 && (
        <Chip
          size="small"
          label={`My classes · ${frac(mine)}`}
          color={myClasses ? 'primary' : 'default'}
          variant={myClasses ? 'filled' : 'outlined'}
          onClick={toggleMyClasses}
        />
      )}
    </Stack>
  )
}

function Row({ quest, era, doneAt, by, onOpen }: { quest: QuestEntry; era: Era | null; doneAt?: number; by?: string; onOpen: (q: QuestEntry) => void }): JSX.Element {
  const status = by === undefined ? '' : doneAt === undefined ? 'Completed' : formatDate(doneAt)
  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="baseline"
      role="button"
      tabIndex={0}
      data-testid="quests-completed-row"
      onClick={() => onOpen(quest)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onOpen(quest)
      }}
      sx={{ py: 0.4, px: 0.75, borderRadius: 1, cursor: 'pointer', minWidth: 0, '&:hover': { bgcolor: 'action.hover' } }}
    >
      <Typography variant="body2" sx={{ fontWeight: 600, flexShrink: 0, color: by ? 'success.main' : 'text.primary' }}>
        {quest.name}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
        {[era ? ERA_LABEL[era] : '', quest.startZone ?? ''].filter(Boolean).join(' · ')}
      </Typography>
      <Box sx={{ flexGrow: 1 }} />
      {by !== undefined && (
        <Typography variant="caption" color="text.disabled" sx={{ flexShrink: 0 }}>
          {by === 'log' ? 'from log' : 'marked'}
        </Typography>
      )}
      <Typography variant="caption" sx={{ color: 'success.main', flexShrink: 0 }}>
        {status}
      </Typography>
    </Stack>
  )
}

/** The Completed view: summary, filters, list. `classes` is the character's resolved loadout. */
export function CompletedQuests({ classes, onOpen }: { classes: readonly string[]; onOpen: (q: QuestEntry) => void }): JSX.Element {
  const [record, api] = useQuestCompletions()
  const [done, setDone] = useState<DoneFilter>('done')
  const [era, setEra] = useState<EraFilter>('')
  const [zone, setZone] = useState('')
  const [myClasses, setMyClasses] = useState(false)
  const rows = useMemo(
    () => completedRows(QUEST_CATALOG, doneIndex(record), { done, era, zone, classes: myClasses ? classes : [] }),
    [record, done, era, zone, myClasses, classes]
  )
  const shown = rows.slice(0, LIST_CAP)
  return (
    <Stack spacing={1.5} sx={{ flexGrow: 1, minHeight: 0 }} data-testid="quests-completed">
      <Summary classes={classes} />
      <Filters
        done={done}
        setDone={setDone}
        era={era}
        setEra={setEra}
        zone={zone}
        setZone={setZone}
        classes={classes}
        myClasses={myClasses}
        toggleMyClasses={() => setMyClasses((v) => !v)}
      />
      <Paper variant="outlined" sx={{ p: 1, flexGrow: 1, minHeight: 0, overflow: 'auto' }}>
        {!api.ready ? (
          <Typography variant="caption" color="text.disabled">Reading your completed quests...</Typography>
        ) : shown.length === 0 ? (
          <Typography variant="caption" color="text.disabled" data-testid="quests-completed-empty">
            {done === 'done' ? 'No completed quests match these filters yet.' : 'Nothing left here. Every quest that matches is complete.'}
          </Typography>
        ) : (
          shown.map((r) => <Row key={r.quest.page} quest={r.quest} era={r.era} doneAt={r.done?.doneAt} by={r.done?.by} onOpen={onOpen} />)
        )}
      </Paper>
      <Typography variant="caption" color="text.disabled" sx={{ flexShrink: 0 }}>
        {`${rows.length > LIST_CAP ? `Showing ${String(LIST_CAP)} of ${String(rows.length)}. ` : ''}A quest is recorded from your log when its last required item reaches the quest giver. Mark the rest on the quest page.`}
      </Typography>
    </Stack>
  )
}

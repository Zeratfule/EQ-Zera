// THE EPICS TAB (EQ Zera, Rulers of Kunark, 2026-12-09).
//
// One class's epic 1.0 at a time, opening on the character's own class: the weapon, who starts it
// and where, a progress bar over the wiki walkthrough, the key pieces ticked off the loot history,
// and links to the wiki page and the class's eqprogression.com guide (linked, never copied).
//
// ONE TRACKER, NOT TWO. The checklist is the Quests tab's own: `useQuestProgress` for what the log
// proves (turn-ins, hails, held items) and `useQuestPins` for hand ticks, keyed by the same wiki
// page. Tracking the epic here pins it in the Quests tab, and a step ticked in either tab is ticked
// in both.
//
// The class pick is session-remembered (`eq.epics.class`): a view unmounts on every tab switch, and
// a map chip's round trip must come back to the epic it left.

import { type JSX, useMemo } from 'react'
import { Box, Paper, Stack, Typography } from '@mui/material'
import type { ClassName } from '../../../../shared/questIndex'
import {
  defaultEpicClass,
  epicKeyPieces,
  epicQuestsByClass,
  myEpicClasses,
  sanitizeEpicClass
} from '../../../../shared/epics'
import type { AppRouting } from '../../appRouting'
import { useResolvedClasses } from '../alerts/lineIntel'
import { useRemembered } from '../gear/useAreaMemory'
import { QuestSteps } from '../quests/QuestSteps'
import { MapZones, NextStepCard } from '../quests/QuestGuide'
import { useQuestGuide } from '../quests/useQuestGuide'
import { openTravelTo } from '../travel/openTravel'
import { QUEST_CATALOG } from '../quests/questSearch'
import { isPinned, ticksFor, useQuestPins } from '../quests/useQuestPins'
import { useQuestProgress } from '../quests/useQuestProgress'
import { useQuestItems } from '../quests/useQuestItems'
import { ClassPicker, EpicHeader, EpicProgress, GuideLinks, KeyPieces, Panel } from './EpicPanels'
import type { QuestEntry } from '@shared/types'

type Routing = Pick<AppRouting, 'openLoot' | 'openMap' | 'openQuestPage' | 'selectView'>

/** Built once: the catalog is committed data. */
let BY_CLASS: Map<ClassName, QuestEntry> | null = null
function epicsByClass(): Map<ClassName, QuestEntry> {
  BY_CLASS ??= epicQuestsByClass(QUEST_CATALOG)
  return BY_CLASS
}

/** A class with no wiki walkthrough: say so, and still give the weapon and the outside guide. */
function NoGuide({ cls }: { cls: ClassName }): JSX.Element {
  return (
    <Stack spacing={1.5} sx={{ maxWidth: 640 }}>
      <EpicHeader cls={cls} quest={null} />
      <Paper variant="outlined" sx={{ p: 1.25 }} data-testid="epics-empty">
        <Typography variant="body2">The wiki has no {cls} epic walkthrough yet, so there is no checklist to track here.</Typography>
      </Paper>
      <GuideLinks cls={cls} quest={null} />
    </Stack>
  )
}

/** The left column and the checklist beside it. */
function EpicBody({ cls, quest, routing }: { cls: ClassName; quest: QuestEntry; routing: Routing }): JSX.Element {
  const [pins, api] = useQuestPins()
  const pages = useMemo(() => [quest.page], [quest.page])
  const progress = useQuestProgress(pages).get(quest.page)
  const { items } = useQuestItems()
  const heldKeys = useMemo(() => new Set(items.map((it) => it.key)), [items])
  const pieces = useMemo(() => epicKeyPieces(quest, heldKeys), [quest, heldKeys])
  const pinned = isPinned(pins, quest.page)
  const steps = quest.steps ?? []
  const ticks = ticksFor(pins, quest.page)
  // The quest page's guide (quest guide wave): the next step and where, each step's needs, the map.
  const guide = useQuestGuide(quest, progress, ticks)
  const onRoute = (zone: string): void => {
    openTravelTo(zone, () => routing.selectView('travel'))
  }
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 1.5,
        gridTemplateColumns: { xs: '1fr', md: 'minmax(280px, 380px) minmax(0, 1fr)' },
        flexGrow: 1,
        minHeight: 0
      }}
    >
      <Stack spacing={1.5} sx={{ minHeight: 0, overflow: 'auto', pr: 0.5 }}>
        <EpicHeader cls={cls} quest={quest} />
        <EpicProgress
          progress={progress}
          total={steps.length}
          pinned={pinned}
          ready={api.ready}
          onTrack={() => api.toggle(quest.page)}
          onOpenQuest={() => routing.openQuestPage(quest.page)}
        />
        <KeyPieces pieces={pieces} onOpenLoot={routing.openLoot} />
        <GuideLinks cls={cls} quest={quest} />
      </Stack>
      <Stack spacing={1.5} sx={{ minHeight: 0, overflow: 'auto', pr: 0.5 }}>
        <MapZones zones={guide.mapZones} quest={quest.page} name={quest.name} onOpenMap={routing.openMap} />
        <NextStepCard guide={guide} steps={steps} quest={quest.page} name={quest.name} onOpenMap={routing.openMap} onRoute={onRoute} />
        <Panel title={`Steps · ${String(progress?.done ?? 0)}/${String(steps.length)}`} testid="epics-steps">
          <QuestSteps
            steps={steps}
            progress={progress}
            ticks={ticks}
            onTick={pinned && api.ready ? (step, on) => api.tick(quest.page, step, on) : null}
            chips={guide.locs.steps}
            needs={guide.needs}
            quest={quest.page}
            onOpenMap={routing.openMap}
          />
        </Panel>
      </Stack>
    </Box>
  )
}

export default function EpicsView({ routing }: { routing: Routing }): JSX.Element {
  const classes = useResolvedClasses()
  const [picked, setPicked] = useRemembered<ClassName | null>('eq.epics.class', sanitizeEpicClass)
  const cls = defaultEpicClass(picked, classes)
  const mine = useMemo(() => myEpicClasses(classes), [classes])
  const byClass = epicsByClass()
  const withGuide = useMemo(() => new Set(byClass.keys()), [byClass])
  const quest = byClass.get(cls) ?? null
  return (
    <Stack spacing={1.5} sx={{ height: '100%', minHeight: 0 }} data-testid="epics-view" data-class={cls}>
      <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography variant="h6">Epics</Typography>
        <ClassPicker cls={cls} mine={mine} withGuide={withGuide} onPick={setPicked} />
      </Stack>
      {quest === null ? <NoGuide cls={cls} /> : <EpicBody cls={cls} quest={quest} routing={routing} />}
    </Stack>
  )
}

/** The App.tsx mount, in the `QuestsBranch` idiom. */
export function EpicsBranch({ view, viewKey, routing }: { view: string; viewKey: string; routing: Routing }): JSX.Element | null {
  return view === 'epics' ? <EpicsView key={viewKey} routing={routing} /> : null
}

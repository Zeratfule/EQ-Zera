// QuestGuide.tsx — the quest page's "what next, and where" blocks (quest guide wave, 2026-12-09):
// the NEXT STEP card, each step's collapsible "Where" row, the STILL NEEDED list and the
// "Show on map" zone buttons. The Quests tab's page and the Epics tab both draw them.
//
// They draw what shared/questGuide.ts gathered (through ./useQuestGuide.ts) and decide nothing:
// every place is a QuestLocChip, so a rebuilt-zone point is dimmed and opens its zone unmarked here
// exactly as everywhere else on the page.
//
// COMPACT BY DEFAULT. A step's "Where" row is closed until asked for (a quest with twelve steps
// would otherwise be a wall), and an item line shows its first few places and a count of the rest.

import { type JSX, useState } from 'react'
import { Box, Button, Paper, Stack, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import MapIcon from '@mui/icons-material/Map'
import RouteIcon from '@mui/icons-material/Route'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import type { ItemNeed, NamedZone, NeededGroup, NpcNeed, QuestMapZone, StepNeeds } from '../../../../shared/questGuide'
import type { QuestLocChip as Loc } from '../../../../shared/questLocations'
import type { MapAnchor } from '../maps/mapTarget'
import { travelZone } from '../travel/openTravel'
import { QuestLocChip } from './QuestLocChip'
import type { QuestGuide } from './useQuestGuide'

type OpenMap = ((a: MapAnchor) => void) | undefined

/** Places one item line shows; the rest are a count. */
const MAX_NEED_CHIPS = 3
/** Zone buttons the map row shows. */
const MAX_MAP_ZONES = 5

function Chips({ chips, quest, onOpenMap }: { chips: readonly Loc[]; quest: string; onOpenMap: OpenMap }): JSX.Element {
  return (
    <>
      {chips.map((c) => (
        <QuestLocChip key={c.key} chip={c} quest={quest} onOpenMap={onOpenMap} />
      ))}
    </>
  )
}

/** One needed item: held (a tick), or where it comes from — ground spawns first, then droppers. */
export function NeedItem({ need, quest, onOpenMap }: { need: ItemNeed; quest: string; onOpenMap: OpenMap }): JSX.Element {
  const places = need.places
  const hidden = Math.max(0, places.length - MAX_NEED_CHIPS) + need.more
  const verb = need.ground.length > 0 && need.rows.length === 0 ? 'on the ground at' : 'drops from'
  return (
    <Stack direction="row" spacing={0.5} alignItems="center" useFlexGap flexWrap="wrap" data-testid="quest-need-item" data-item={need.item} data-held={need.held ? 'true' : 'false'}>
      {need.held && <CheckIcon sx={{ fontSize: 14, color: 'success.main' }} />}
      <Typography variant="caption" sx={{ fontWeight: 600, color: need.held ? 'success.main' : 'text.primary' }}>
        {need.item}
      </Typography>
      {need.held ? (
        <Typography variant="caption" color="text.secondary">
          you have it
        </Typography>
      ) : places.length === 0 ? (
        <Typography variant="caption" color="text.disabled">
          no known drop
        </Typography>
      ) : (
        <>
          <Typography variant="caption" color="text.secondary">
            {verb}
          </Typography>
          <Chips chips={places.slice(0, MAX_NEED_CHIPS)} quest={quest} onOpenMap={onOpenMap} />
          {hidden > 0 && (
            <Typography variant="caption" color="text.disabled">
              +{hidden} more
            </Typography>
          )}
        </>
      )}
    </Stack>
  )
}

/** One NPC a step names: its places, or its name and zone when the bestiary places it nowhere. */
function NeedNpc({ npc, quest, onOpenMap }: { npc: NpcNeed; quest: string; onOpenMap: OpenMap }): JSX.Element {
  return (
    <Stack direction="row" spacing={0.5} alignItems="center" useFlexGap flexWrap="wrap" data-testid="quest-need-npc" data-npc={npc.name}>
      {npc.chips.length > 0 ? (
        <Chips chips={npc.chips} quest={quest} onOpenMap={onOpenMap} />
      ) : (
        <Typography variant="caption" color="text.secondary">
          {[npc.name, npc.zoneName].filter(Boolean).join(' · ')}
        </Typography>
      )}
    </Stack>
  )
}

/** What one step needs: the items it names, then the NPCs it links. */
export function NeedsList({ needs, quest, onOpenMap }: { needs: StepNeeds; quest: string; onOpenMap: OpenMap }): JSX.Element {
  return (
    <Stack spacing={0.4} data-testid="quest-needs">
      {needs.items.map((n) => (
        <NeedItem key={n.item} need={n} quest={quest} onOpenMap={onOpenMap} />
      ))}
      {needs.npcs.map((n) => (
        <NeedNpc key={n.page} npc={n} quest={quest} onOpenMap={onOpenMap} />
      ))}
    </Stack>
  )
}

const needsCount = (n: StepNeeds): string => {
  const parts: string[] = []
  if (n.items.length > 0) parts.push(`${String(n.items.length)} ${n.items.length === 1 ? 'item' : 'items'}`)
  if (n.npcs.length > 0) parts.push(`${String(n.npcs.length)} ${n.npcs.length === 1 ? 'NPC' : 'NPCs'}`)
  return parts.join(', ')
}

/** A step's "Where" row: closed until asked for, nothing at all when the step names nothing. */
export function StepWhere({ needs, quest, onOpenMap }: { needs: StepNeeds | undefined; quest: string; onOpenMap: OpenMap }): JSX.Element | null {
  const [open, setOpen] = useState(false)
  if (needs === undefined || (needs.items.length === 0 && needs.npcs.length === 0)) return null
  return (
    <Box sx={{ mt: 0.25 }}>
      <Button
        size="small"
        data-testid="quest-step-where-toggle"
        onClick={() => setOpen(!open)}
        endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
        sx={{ minWidth: 0, p: 0, px: 0.5, fontSize: 11, textTransform: 'none', color: 'text.secondary' }}
      >
        {`Where · ${needsCount(needs)}`}
      </Button>
      {open && (
        <Box sx={{ pl: 0.5, pt: 0.25 }} data-testid="quest-step-where">
          <NeedsList needs={needs} quest={quest} onOpenMap={onOpenMap} />
        </Box>
      )}
    </Box>
  )
}

/** "Route from East Freeport to Ak'Anon", "You are in Ak'Anon", or nothing when Travel cannot route there. */
function RouteLink({ zone, here, onRoute }: { zone: NamedZone; here: NamedZone | null; onRoute?: (zone: string) => void }): JSX.Element | null {
  if (here !== null && here.zone === zone.zone) {
    return (
      <Typography variant="caption" sx={{ color: 'success.main' }} data-testid="quest-next-here">
        You are in {zone.name}
      </Typography>
    )
  }
  if (!onRoute || travelZone(zone.zone) === null) return null
  const label = here === null ? `Route to ${zone.name}` : `Route from ${here.name} to ${zone.name}`
  return (
    <Button size="small" variant="outlined" startIcon={<RouteIcon />} onClick={() => onRoute(zone.zone)} data-testid="quest-next-route" data-zone={zone.zone} sx={{ textTransform: 'none' }}>
      {label}
    </Button>
  )
}

export interface NextStepProps {
  guide: QuestGuide
  steps: readonly string[]
  quest: string
  /** the quest's name, the map jump's label */
  name: string
  onOpenMap: OpenMap
  onRoute?: (zone: string) => void
}

/** The first step not done, where it happens and what it needs. Nothing once every step is done. */
export function NextStepCard({ guide, steps, quest, name, onOpenMap, onRoute }: NextStepProps): JSX.Element | null {
  const i = guide.next
  if (i === null) return null
  const chips = guide.locs.steps[i] ?? []
  const needs = guide.needs[i]
  const zone = guide.nextZone
  return (
    <Paper variant="outlined" sx={{ p: 1.25, borderColor: 'primary.main' }} data-testid="quest-next-step" data-step={i}>
      <Typography variant="caption" className="eq-display-label" sx={{ display: 'block', color: 'primary.main', mb: 0.5 }}>
        {`Next step · ${String(i + 1)} of ${String(steps.length)}`}
      </Typography>
      <Typography variant="body2" data-testid="quest-next-step-text">
        {steps[i]}
      </Typography>
      {chips.length > 0 && (
        <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" sx={{ mt: 0.5 }} data-testid="quest-next-step-locs">
          <Chips chips={chips} quest={quest} onOpenMap={onOpenMap} />
        </Stack>
      )}
      {needs !== undefined && (needs.items.length > 0 || needs.npcs.length > 0) && (
        <Box sx={{ mt: 0.75 }}>
          <NeedsList needs={needs} quest={quest} onOpenMap={onOpenMap} />
        </Box>
      )}
      {zone !== null && (
        <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
          <RouteLink zone={zone} here={guide.here} onRoute={onRoute} />
          {onOpenMap && (
            <Button size="small" startIcon={<MapIcon />} onClick={() => onOpenMap({ zone: zone.zone, label: name, quest })} data-testid="quest-next-map" data-zone={zone.zone} sx={{ textTransform: 'none' }}>
              {`Map of ${zone.name}`}
            </Button>
          )}
        </Stack>
      )}
    </Paper>
  )
}

function NeededGroupBlock({ group, quest, onOpenMap }: { group: NeededGroup; quest: string; onOpenMap: OpenMap }): JSX.Element {
  return (
    <Box data-testid="quest-still-group" data-zone={group.zone ?? ''}>
      <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
        {`${group.name} · ${String(group.items.length)}`}
      </Typography>
      <Stack spacing={0.4} sx={{ pl: 1 }}>
        {group.items.map((n) => (
          <NeedItem key={n.item} need={n} quest={quest} onOpenMap={onOpenMap} />
        ))}
      </Stack>
    </Box>
  )
}

/** The required items not looted yet, by zone, and the ones already held. Nothing when the quest needs none. */
export function StillNeeded({ still, quest, onOpenMap }: { still: QuestGuide['still']; quest: string; onOpenMap: OpenMap }): JSX.Element | null {
  const missing = still.missing
  const total = missing + still.held.length
  if (total === 0) return null
  return (
    <Paper variant="outlined" sx={{ p: 1.25 }} data-testid="quest-still-needed">
      <Typography variant="caption" className="eq-display-label" sx={{ display: 'block', color: 'text.secondary', mb: 0.75 }}>
        {missing === 0 ? `Still needed · none, you have all ${String(total)}` : `Still needed · ${String(missing)} of ${String(total)}`}
      </Typography>
      <Stack spacing={0.75}>
        {still.groups.map((g) => (
          <NeededGroupBlock key={g.zone ?? g.name} group={g} quest={quest} onOpenMap={onOpenMap} />
        ))}
        {still.held.length > 0 && (
          <Stack direction="row" spacing={0.5} alignItems="center" useFlexGap flexWrap="wrap" data-testid="quest-still-held">
            <CheckIcon sx={{ fontSize: 14, color: 'success.main' }} />
            <Typography variant="caption" sx={{ color: 'success.main' }}>
              {`You have: ${still.held.join(', ')}`}
            </Typography>
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}

/** "Show on map": one button per zone holding this quest's points, opening it with them pinned. */
export function MapZones({ zones, quest, name, onOpenMap }: { zones: readonly QuestMapZone[]; quest: string; name: string; onOpenMap: OpenMap }): JSX.Element | null {
  if (zones.length === 0 || !onOpenMap) return null
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" useFlexGap flexWrap="wrap" data-testid="quest-map-zones">
      <Typography variant="caption" color="text.secondary">
        Show on map
      </Typography>
      {zones.slice(0, MAX_MAP_ZONES).map((z) => (
        <Button
          key={z.zone}
          size="small"
          variant="outlined"
          startIcon={<MapIcon />}
          onClick={() => onOpenMap({ zone: z.zone, label: name, quest })}
          data-testid="quest-map-zone"
          data-zone={z.zone}
          sx={{ textTransform: 'none', py: 0, fontSize: 12 }}
        >
          {`${z.name} · ${String(z.points)} ${z.points === 1 ? 'point' : 'points'}`}
        </Button>
      ))}
    </Stack>
  )
}

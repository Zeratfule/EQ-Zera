// QuestGuideItems.tsx — a quest's required items, ONE section (quest guide wave, 2026-12-09): the
// items still needed, grouped by the zone each is best fetched in, each with where it comes from,
// then the ones this character has already looted. It replaced the page's older "Items needed"
// chips and the "Where to get it" list beneath them, which said the same things twice.
//
// WHERE IT COMES FROM, in the order shared/questGuide.ts trusts it: a ground spawn the walkthrough's
// table places (with the table's note), the mobs that drop it, else the STEP that hands it over
// ("from Merchant Tyslin · step 3", the step reference scrolling to that step), else "source not
// known". Every item name is still the chip that opens it in the Loot tab, ticked once looted.

import type { JSX } from 'react'
import { Box, Chip, Link, Paper, Stack, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import type { ItemNeed, NeededGroup, StillNeeded } from '../../../../shared/questGuide'
import type { GroundSpawnLoc } from '../../../../shared/questGroundSpawns'
import type { LootedQuestItem } from '../../../../shared/questIndex'
import { questItemKey } from '../../../../shared/questIndex'
import type { MapAnchor } from '../maps/mapTarget'
import { QuestLocChip } from './QuestLocChip'

type OpenMap = ((a: MapAnchor) => void) | undefined
type OpenLoot = ((item: string) => void) | undefined

/** Places one item line shows; the rest are a count. */
const MAX_NEED_CHIPS = 3

/** The item's name: the Loot tab's chip (ticked, with a count, once looted) or plain words. */
function ItemName({ name, held, onOpenLoot }: { name: string; held: LootedQuestItem | true | undefined; onOpenLoot: OpenLoot }): JSX.Element {
  const count = held !== undefined && held !== true && held.count > 1 ? ` ×${String(held.count)}` : ''
  if (!onOpenLoot) {
    return (
      <Typography variant="caption" sx={{ fontWeight: 600, color: held ? 'success.main' : 'text.primary' }}>
        {name}
      </Typography>
    )
  }
  return (
    <Chip
      size="small"
      variant="outlined"
      label={`${name}${count}`}
      icon={held ? <CheckIcon sx={{ fontSize: 14 }} /> : undefined}
      color={held ? 'success' : 'default'}
      onClick={() => onOpenLoot(name)}
      data-testid="quest-item-chip"
      sx={{ maxWidth: '100%', height: 22, '& .MuiChip-label': { fontWeight: 600, fontSize: 12 } }}
    />
  )
}

/** "step 3": scrolls the page to that step. */
function StepRef({ step }: { step: number }): JSX.Element {
  const go = (): void => {
    document.querySelector(`[data-testid="quest-step"][data-step="${String(step)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  return (
    <Link component="button" variant="caption" onClick={go} data-testid="quest-need-step" data-step={step} sx={{ verticalAlign: 'baseline' }}>
      step {step + 1}
    </Link>
  )
}

/** A ground spawn (or object) a walkthrough table places for this item, with the table's note. */
function GroundBit({ g, quest, onOpenMap }: { g: GroundSpawnLoc; quest: string; onOpenMap: OpenMap }): JSX.Element {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }} data-testid="quest-ground-spawn" data-item={g.spawn.item} data-kind={g.spawn.kind ?? 'ground'}>
      <QuestLocChip chip={g.chip} quest={quest} onOpenMap={onOpenMap} lead={g.spawn.kind === 'object' ? 'object' : 'ground spawn'} />
      {g.spawn.note !== undefined && (
        <Typography variant="caption" color="text.secondary" data-testid="quest-ground-spawn-note">
          {g.spawn.note}
        </Typography>
      )}
    </Box>
  )
}

/** Where one item comes from, in the words and chips of whichever source answered. */
function Source({ need, quest, onOpenMap }: { need: ItemNeed; quest: string; onOpenMap: OpenMap }): JSX.Element {
  if (need.ground.length > 0 && need.rows.length === 0) {
    return (
      <>
        {need.ground.map((g) => (
          <GroundBit key={g.chip.key} g={g} quest={quest} onOpenMap={onOpenMap} />
        ))}
      </>
    )
  }
  const hidden = Math.max(0, need.places.length - MAX_NEED_CHIPS) + need.more
  const from = need.rows.length === 0 ? need.from : undefined
  if (need.places.length === 0 && from === undefined) {
    return (
      <Typography variant="caption" color="text.disabled">
        source not known
      </Typography>
    )
  }
  return (
    <>
      <Typography variant="caption" color="text.secondary">
        {from === undefined ? 'drops from' : from.npc === undefined ? 'from' : `from ${from.npc} ·`}
      </Typography>
      {from !== undefined && <StepRef step={from.step} />}
      {need.places.slice(0, MAX_NEED_CHIPS).map((c) => (
        <QuestLocChip key={c.key} chip={c} quest={quest} onOpenMap={onOpenMap} />
      ))}
      {hidden > 0 && (
        <Typography variant="caption" color="text.disabled">
          +{hidden} more
        </Typography>
      )}
    </>
  )
}

const sourceKind = (n: ItemNeed): string => (n.rows.length > 0 ? 'drop' : n.ground.length > 0 ? 'ground' : n.from ? 'step' : 'none')

/** One needed item: its name (the Loot chip) and, unless held, where it comes from. */
export function NeedItem({ need, quest, onOpenMap, onOpenLoot }: { need: ItemNeed; quest: string; onOpenMap: OpenMap; onOpenLoot?: OpenLoot }): JSX.Element {
  return (
    <Stack
      direction="row"
      spacing={0.5}
      alignItems="center"
      useFlexGap
      flexWrap="wrap"
      data-testid="quest-need-item"
      data-item={need.item}
      data-held={need.held ? 'true' : 'false'}
      data-source={sourceKind(need)}
    >
      <ItemName name={need.item} held={need.held ? true : undefined} onOpenLoot={onOpenLoot} />
      {need.held ? (
        <Typography variant="caption" color="text.secondary">
          you have it
        </Typography>
      ) : (
        <Source need={need} quest={quest} onOpenMap={onOpenMap} />
      )}
    </Stack>
  )
}

function GroupBlock({ group, quest, onOpenMap, onOpenLoot }: { group: NeededGroup; quest: string; onOpenMap: OpenMap; onOpenLoot: OpenLoot }): JSX.Element {
  return (
    <Box data-testid="quest-still-group" data-zone={group.zone ?? ''}>
      <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
        {`${group.name} · ${String(group.items.length)}`}
      </Typography>
      <Stack spacing={0.5} sx={{ pl: 1, mt: 0.25 }}>
        {group.items.map((n) => (
          <NeedItem key={n.item} need={n} quest={quest} onOpenMap={onOpenMap} onOpenLoot={onOpenLoot} />
        ))}
      </Stack>
    </Box>
  )
}

export interface ItemsGuideProps {
  still: StillNeeded
  quest: string
  onOpenMap: OpenMap
  onOpenLoot?: OpenLoot
  /** the looted items, by `questItemKey` (for the counts on the held chips) */
  held?: ReadonlyMap<string, LootedQuestItem>
}

/** "Items · 1 of 4 looted": what is still needed, by zone, then what is held. Nothing when the quest needs none. */
export function ItemsGuide({ still, quest, onOpenMap, onOpenLoot, held }: ItemsGuideProps): JSX.Element | null {
  const total = still.missing + still.held.length
  if (total === 0) return null
  const title = still.missing === 0 ? `Items · all ${String(total)} looted` : `Items · ${String(still.held.length)} of ${String(total)} looted`
  return (
    <Paper variant="outlined" sx={{ p: 1.25 }} data-testid="quest-still-needed">
      <Typography variant="caption" className="eq-display-label" sx={{ display: 'block', color: 'text.secondary', mb: 0.75 }}>
        {title}
      </Typography>
      <Stack spacing={0.75}>
        {still.groups.map((g) => (
          <GroupBlock key={g.zone ?? g.name} group={g} quest={quest} onOpenMap={onOpenMap} onOpenLoot={onOpenLoot} />
        ))}
        {still.held.length > 0 && (
          <Stack direction="row" spacing={0.5} alignItems="center" useFlexGap flexWrap="wrap" data-testid="quest-still-held">
            <Typography variant="caption" sx={{ color: 'success.main' }}>
              Looted
            </Typography>
            {still.held.map((name) => (
              <ItemName key={name} name={name} held={held?.get(questItemKey(name)) ?? true} onOpenLoot={onOpenLoot} />
            ))}
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}

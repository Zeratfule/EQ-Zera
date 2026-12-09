// QuestWhere.tsx — the "where" lists of a quest page (quest locations wave): the ground spawns that
// are not a needed item, and where each NPC the quest involves stands. Where each NEEDED item comes
// from moved to the merged Items section (./QuestGuideItems.tsx, quest guide wave).
//
// Both read what shared/questLocations.ts already resolved and draw it; neither decides anything.
// An item no mob drops and no table locates has no line at all ("no known source" under every quest
// reward would be noise), and an NPC the bestiary cannot place is listed by name only, exactly as the
// section always listed them. A needed item a walkthrough TABLE says lies on the ground gets a
// "ground spawn" line instead of a dropper (shared/questGroundSpawns.ts); the table's other rows —
// Tarton's Wheel's ten rods, the harpsichord the keys combine in — are the page's own block.

import type { JSX } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import type { GroundSpawnLoc } from '../../../../shared/questGroundSpawns'
import type { QuestLocations } from '../../../../shared/questLocations'
import type { MapAnchor } from '../maps/mapTarget'
import { QuestLocChip } from './QuestLocChip'

type OpenMap = ((a: MapAnchor) => void) | undefined

/** What a ground-spawn line calls the thing: picked up off the ground, or a world object to use. */
const spawnWord = (g: GroundSpawnLoc): string => (g.spawn.kind === 'object' ? 'object' : 'ground spawn')

/** "Ruined harpsichord": the table's words, capitalised as a line's first word. */
const asTitle = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * One ground spawn (or object) a walkthrough table locates: "Harpsichord Black Key [ground spawn ·
 * Nektropos Castle (-37, 130)] Southwest, on the chessboard…". The chip is the same one the steps
 * use — it jumps only when the step rules placed the point on one map.
 */
function GroundLine({ g, quest, onOpenMap }: { g: GroundSpawnLoc; quest: string; onOpenMap: OpenMap }): JSX.Element {
  return (
    <Box data-testid="quest-ground-spawn" data-item={g.spawn.item} data-kind={g.spawn.kind ?? 'ground'}>
      <Typography variant="caption" sx={{ fontWeight: 600, mr: 0.75 }}>
        {asTitle(g.spawn.item)}
      </Typography>
      <Box component="span" sx={{ display: 'inline-flex', verticalAlign: 'middle', mr: 0.75 }}>
        <QuestLocChip chip={g.chip} quest={quest} onOpenMap={onOpenMap} lead={spawnWord(g)} />
      </Box>
      {g.spawn.note !== undefined && (
        <Typography variant="caption" color="text.secondary" data-testid="quest-ground-spawn-note">
          {g.spawn.note}
        </Typography>
      )}
    </Box>
  )
}

/** The ground spawns and objects that are not a needed item: one line each. */
export function GroundSpawnList({ ground, quest, onOpenMap }: { ground: readonly GroundSpawnLoc[]; quest: string; onOpenMap: OpenMap }): JSX.Element {
  return (
    <Stack spacing={0.5} data-testid="quest-ground-spawns">
      {ground.map((g) => (
        <GroundLine key={g.chip.key} g={g} quest={quest} onOpenMap={onOpenMap} />
      ))}
    </Stack>
  )
}

/** "NPCs involved": each name, and its chips when the bestiary places it. */
export function NpcList({ npcs, quest, onOpenMap }: { npcs: QuestLocations['npcs']; quest: string; onOpenMap: OpenMap }): JSX.Element {
  return (
    <Stack spacing={0.5} data-testid="quest-npcs">
      {npcs.map((n) => (
        <Stack key={n.name} direction="row" spacing={0.75} alignItems="center" useFlexGap flexWrap="wrap" data-testid="quest-npc">
          <Typography variant="body2" color="text.secondary">
            {n.name}
          </Typography>
          {n.chips.map((c) => (
            <QuestLocChip key={c.key} chip={c} quest={quest} onOpenMap={onOpenMap} />
          ))}
        </Stack>
      ))}
    </Stack>
  )
}

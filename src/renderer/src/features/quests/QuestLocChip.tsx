// QuestLocChip.tsx — one "where" on a quest page: "Rylin Coil · Ak'Anon (1469, -190)".
//
// A chip with a MAP STEM and a POINT is a jump: the Maps tab on that zone, centred on the point,
// with a target marker (features/maps/mapTarget.ts). A chip with a stem and no point opens the zone
// and marks nothing. A chip without a stem — a zone the table cannot place, or a coordinate whose
// zone the words do not settle — is plain text: the numbers are real, the map would be a guess.
//
// WHERE THE NUMBERS CAME FROM is the hover, in one clause: the quest page, the NPC's own wiki page,
// or both agreeing. The resolver's longer reasoning is the audit script's business, not the
// player's (AGENTS.md tooltip diet).
//
// A POINT IN A REBUILT ZONE (Cabilis, Tomar's Terrorfields: shared/questStaleLocs.ts) predates Rulers
// of Kunark. The chip still shows the wiki's numbers, dimmed and struck through, its hover says why,
// and its jump opens the zone with no target marker: a marker on the new map at the old numbers
// would be a confident lie.

import type { JSX } from 'react'
import { Chip } from '@mui/material'
import PlaceIcon from '@mui/icons-material/Place'
import type { QuestLocChip as Loc } from '../../../../shared/questLocations'
import { staleLocNoteFor } from '../../../../shared/questStaleLocs'
import type { MapAnchor } from '../maps/mapTarget'
import { Tooltip } from '../../lib/Tooltip'
import { formatQuestLoc } from './questLocIndex'
import { QUEST_BY_PAGE } from './questSearch'

/** The chip's words: who, where, the point — each only when known. */
export function chipLabel(c: Pick<Loc, 'name' | 'zoneName' | 'loc'>): string {
  const head = [c.name, c.zoneName].filter((s): s is string => s !== undefined && s !== '').join(' · ')
  const point = c.loc ? formatQuestLoc(c.loc) : ''
  return [head, point].filter((s) => s !== '').join(' ')
}

/** The rebuilt-zone note for a chip that states a point, else null; `quest` is its page (for the start zone). */
function chipStaleNote(c: Pick<Loc, 'zone' | 'zoneName' | 'loc'>, quest: string): string | null {
  return staleLocNoteFor(c, QUEST_BY_PAGE.get(quest)?.startZone)
}

/** One clause on where the numbers came from. */
function provenance(c: Loc): string {
  const who = c.name ?? 'the NPC'
  if (c.sources.includes('quest') && c.sources.includes('npc')) return `The quest page and ${who}'s wiki page agree`
  if (c.sources.includes('npc')) return `From ${who}'s wiki page`
  return 'From the quest page'
}

function hover(c: Loc, quest: string): string {
  const stale = chipStaleNote(c, quest)
  if (stale !== null) return `${provenance(c)}. ${stale}`
  if (c.zone === undefined) return `${provenance(c)}. ${c.zoneName === undefined ? 'The zone is not stated' : 'No map for this zone'}`
  return `${provenance(c)}. Show on the map`
}

export function QuestLocChip({
  chip,
  quest,
  onOpenMap,
  lead
}: {
  chip: Loc
  quest: string
  onOpenMap?: (a: MapAnchor) => void
  /** words shown in place of the chip's name ("ground spawn" beside the item it is for); the map still names the thing */
  lead?: string
}): JSX.Element {
  const label = chipLabel({ ...chip, name: lead ?? chip.name })
  const zone = chip.zone
  const stale = chipStaleNote(chip, quest) !== null
  const jump = jumpFor(chip, quest, stale, onOpenMap)
  const live = jump !== undefined && !stale
  return (
    <Tooltip title={hover(chip, quest)}>
      <Chip
        size="small"
        variant="outlined"
        color={live ? 'success' : 'default'}
        icon={live ? <PlaceIcon sx={{ fontSize: 14 }} /> : undefined}
        label={label}
        onClick={jump}
        data-testid="quest-loc-chip"
        data-zone={zone ?? ''}
        data-loc={chip.loc ? formatQuestLoc(chip.loc) : ''}
        data-sources={chip.sources.join('+')}
        data-stale={stale ? 'true' : 'false'}
        sx={stale ? STALE_SX : CHIP_SX}
      />
    </Tooltip>
  )
}

const CHIP_SX = { maxWidth: '100%', height: 20, '& .MuiChip-label': { px: 0.75, fontSize: 11 } }
/** A point from before a rebuild: dimmed, dashed, its numbers struck through (see the header). */
const STALE_SX = { ...CHIP_SX, opacity: 0.6, borderStyle: 'dashed', '& .MuiChip-label': { px: 0.75, fontSize: 11, textDecoration: 'line-through' } }

/** The chip's map jump, or undefined when it has no stem; a stale point opens the zone and marks nothing. */
function jumpFor(chip: Loc, quest: string, stale: boolean, onOpenMap: ((a: MapAnchor) => void) | undefined): (() => void) | undefined {
  const zone = chip.zone
  if (zone === undefined || !onOpenMap) return undefined
  const point = chip.loc && !stale ? { loc: chip.loc } : {}
  return () => {
    onOpenMap({ zone, label: chipLabel({ name: chip.name, zoneName: chip.zoneName }), quest, ...point })
  }
}

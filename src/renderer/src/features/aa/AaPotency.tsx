// AaPotency — what an AA's ranks actually give, on its planner row: one always-visible line (the
// value at the rank held, and at the planned rank in the projection green), and a per-rank table
// inside the expanded description. The values come from shared/aaPotency.ts; an AA it cannot read
// shows neither, never a guess.

import type { JSX } from 'react'
import { Box, Tooltip, Typography } from '@mui/material'
import type { AaCatalogEntry } from '@shared/aaCatalog'
import type { AaPotency as Potency } from '@shared/aaPotency'
import { rankCost } from '../../../../shared/aaCatalog'
import { effectTextAt, effectValueAt } from '../../../../shared/aaPotency'
import { EQ_ITEM_COLORS } from '../../lib/ItemWindow'

const PLAN_COLOR = EQ_ITEM_COLORS.projected

function allText(p: Potency, rank: number): string {
  return p.effects.map((e) => effectTextAt(e, rank)).join(', ')
}

function valuesOnly(p: Potency, rank: number): string {
  return p.effects.map((e) => effectValueAt(e, rank)).join(', ')
}

/**
 * Where a curated value came from, on hover. Plain text rather than a link: several sources are
 * hosts main's link allowlist (src/main/security.ts) does not open, and a dead link is worse.
 */
function Source({ source }: { source: Potency['source'] }): JSX.Element | null {
  if (source === null) return null
  const title = source.url === null ? source.text : `${source.text} - ${source.url}`
  return (
    <Tooltip title={title}>
      <Box component="span" data-testid="aa-planner-potency-source" sx={{ ml: 0.75, color: 'text.secondary', textDecoration: 'underline dotted', cursor: 'help' }}>
        source
      </Box>
    </Tooltip>
  )
}

export interface PotencyLineProps {
  potency: Potency
  /** the rank held (0 = none) */
  held: number
  /** the planned rank, only when it is above held */
  plan: number | null
}

/** "Rank 2: 40% chance to resist charm → Rank 4: 80%", or "None held → Rank 1: …". */
export function PotencyLine({ potency, held, plan }: PotencyLineProps): JSX.Element {
  const long = potency.kind === 'rankText'
  const clip = long ? ({ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const) : ({ overflowWrap: 'anywhere' } as const)
  const heldText = held > 0 ? `Rank ${String(held)}: ${allText(potency, held)}` : plan === null ? `None held. Rank 1: ${allText(potency, 1)}` : 'None held'
  const planText = plan === null ? null : `Rank ${String(plan)}: ${held > 0 && !long ? valuesOnly(potency, plan) : allText(potency, plan)}`
  return (
    <Typography variant="caption" component="div" data-testid="aa-planner-potency" sx={{ display: 'block', minWidth: 0, ...clip }}>
      <span data-testid="aa-planner-potency-held">{heldText}</span>
      {planText !== null && (
        <>
          {' → '}
          <Box component="span" data-testid="aa-planner-potency-plan" sx={{ color: PLAN_COLOR, fontWeight: 600 }}>
            {planText}
          </Box>
        </>
      )}
      <Source source={potency.source} />
    </Typography>
  )
}

function costCell(entry: AaCatalogEntry, rank: number): string {
  const c = rankCost(entry, rank)
  if (c === null) return 'unknown'
  return c === 0 ? 'free' : `${String(c)} pts`
}

function header(p: Potency, i: number): string {
  const label = p.effects[i].label
  if (label !== '') return label
  return p.kind === 'rankText' ? 'What it does' : 'Gives'
}

const CELL = { p: '2px 6px', verticalAlign: 'top', overflowWrap: 'anywhere', textAlign: 'left' } as const

export interface PotencyTableProps {
  entry: AaCatalogEntry
  potency: Potency
  held: number
  plan: number | null
  /** the highest rank this loadout's classes can train */
  cap: number
}

function rankMark(rank: number, held: number, plan: number | null): string {
  if (rank === held) return ' held'
  if (rank === plan) return ' plan'
  return ''
}

/** Every rank: what it gives and what it costs; held and planned ranks marked, ranks past the cap muted. */
export function PotencyTable({ entry, potency, held, plan, cap }: PotencyTableProps): JSX.Element {
  const showCost = entry.granted === undefined
  const ranks = Array.from({ length: entry.maxRank }, (_, i) => i + 1)
  return (
    <Box sx={{ mt: 0.5, maxHeight: 260, overflow: 'auto' }}>
      <Box component="table" data-testid="aa-planner-potency-table" sx={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', typography: 'caption' }}>
        <thead>
          <Box component="tr" sx={{ color: 'text.secondary' }}>
            <Box component="th" sx={{ ...CELL, width: '4.5em' }}>
              Rank
            </Box>
            {potency.effects.map((_, i) => (
              <Box component="th" key={i} sx={{ ...CELL, fontWeight: 500 }}>
                {header(potency, i)}
              </Box>
            ))}
            {showCost && (
              <Box component="th" sx={{ ...CELL, width: '5em' }}>
                Cost
              </Box>
            )}
          </Box>
        </thead>
        <tbody>
          {ranks.map((r) => (
            <Box
              component="tr"
              key={r}
              data-testid="aa-planner-potency-rank"
              data-rank={r}
              data-held={r === held ? 'true' : 'false'}
              data-plan={r === plan ? 'true' : 'false'}
              data-capped={r > cap ? 'true' : 'false'}
              sx={{ opacity: r > cap ? 0.45 : 1, bgcolor: r === held ? 'action.selected' : undefined, color: r === plan ? PLAN_COLOR : undefined }}
            >
              <Box component="td" sx={{ ...CELL, fontWeight: r === held || r === plan ? 600 : 400 }}>
                {r}
                {rankMark(r, held, plan)}
              </Box>
              {potency.effects.map((e, i) => (
                <Box component="td" key={i} sx={CELL}>
                  {effectValueAt(e, r)}
                </Box>
              ))}
              {showCost && (
                <Box component="td" sx={CELL}>
                  {costCell(entry, r)}
                </Box>
              )}
            </Box>
          ))}
        </tbody>
      </Box>
      {potency.note !== null && (
        <Typography variant="caption" color="text.secondary" data-testid="aa-planner-potency-note" sx={{ display: 'block', mt: 0.25 }}>
          {potency.note}
        </Typography>
      )}
    </Box>
  )
}

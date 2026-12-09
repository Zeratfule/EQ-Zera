// The Epics tab's panels (EQ Zera, Rulers of Kunark): the class picker, the weapon and where it
// starts, the progress bar, the key pieces and the links out. EpicsView.tsx lays them out.

import { type JSX, type ReactNode } from 'react'
import { Box, Button, Chip, LinearProgress, MenuItem, Paper, Select, Stack, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import type { QuestEntry } from '@shared/types'
import { wikiPageUrl } from '@shared/wiki'
import { CLASS_NAMES, type ClassName } from '../../../../shared/questIndex'
import { EPIC_FACTS, epicReward, epicStepSummary, keyPiecesHeld, type KeyPiece } from '../../../../shared/epics'
import type { QuestProgress } from '../../../../shared/questProgress'
import { formatDate } from '../../lib/formatDate'

export function Panel({ title, testid, children }: { title: string; testid: string; children: ReactNode }): JSX.Element {
  return (
    <Paper variant="outlined" sx={{ p: 1.25 }} data-testid={testid}>
      <Typography variant="caption" className="eq-display-label" sx={{ display: 'block', color: 'text.secondary', mb: 0.75 }}>
        {title}
      </Typography>
      {children}
    </Paper>
  )
}

/** The class menu, plus one chip per class in the character's loadout. */
export function ClassPicker({
  cls,
  mine,
  withGuide,
  onPick
}: {
  cls: ClassName
  mine: readonly ClassName[]
  /** classes the wiki has an epic walkthrough for */
  withGuide: ReadonlySet<ClassName>
  onPick: (c: ClassName) => void
}): JSX.Element {
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
      <Select size="small" value={cls} onChange={(e) => onPick(e.target.value as ClassName)} sx={{ minWidth: 200 }} data-testid="epics-class">
        {CLASS_NAMES.map((c) => (
          <MenuItem key={c} value={c} data-testid="epics-class-option" data-class={c}>
            {c}
            {withGuide.has(c) ? '' : ' (no wiki guide)'}
          </MenuItem>
        ))}
      </Select>
      {mine.map((c) => (
        <Chip
          key={c}
          size="small"
          label={c}
          color={c === cls ? 'primary' : 'default'}
          variant={c === cls ? 'filled' : 'outlined'}
          onClick={() => onPick(c)}
          data-testid="epics-my-class"
          data-class={c}
        />
      ))}
    </Stack>
  )
}

/** The weapon in large type, then where the quest starts and the level it asks for. */
export function EpicHeader({ cls, quest }: { cls: ClassName; quest: QuestEntry | null }): JSX.Element {
  const reward = epicReward(cls, quest)
  const start = quest ? [quest.giver, quest.startZone].filter(Boolean).join(' in ') : ''
  return (
    <Box data-testid="epics-header">
      <Typography variant="caption" color="text.secondary">
        {cls} epic
      </Typography>
      <Typography variant="h5" sx={{ color: 'primary.main', lineHeight: 1.15 }} data-testid="epics-weapon">
        {reward.weapons.join(' and ')}
      </Typography>
      <Stack direction="row" spacing={1.5} alignItems="baseline" flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
        {start !== '' && (
          <Typography variant="caption" color="text.secondary" data-testid="epics-start">
            Starts with {start}
          </Typography>
        )}
        {quest?.minLevel !== undefined && (
          <Typography variant="caption" color="text.secondary" data-testid="epics-level">
            Level {quest.minLevel}+
          </Typography>
        )}
      </Stack>
      {reward.alongTheWay.length > 0 && (
        <Typography variant="caption" color="text.disabled" component="div" sx={{ mt: 0.25 }} data-testid="epics-along">
          Also earned along the way: {reward.alongTheWay.join(', ')}
        </Typography>
      )}
    </Box>
  )
}

/** "12 of 39 steps" over a bar, the completion line, and the Track button that enables hand ticks. */
export function EpicProgress({
  progress,
  total,
  pinned,
  ready,
  onTrack,
  onOpenQuest
}: {
  progress: QuestProgress | undefined
  total: number
  pinned: boolean
  ready: boolean
  onTrack: () => void
  onOpenQuest: () => void
}): JSX.Element {
  const sum = epicStepSummary(progress?.done ?? 0, total)
  return (
    <Panel title="Progress" testid="epics-progress">
      <Stack direction="row" spacing={1} alignItems="baseline">
        <Typography variant="body2" sx={{ fontWeight: 600 }} data-testid="epics-progress-text">
          {sum.text}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {sum.percent}%
        </Typography>
      </Stack>
      <LinearProgress variant="determinate" value={sum.percent} sx={{ my: 0.75, height: 6, borderRadius: 3 }} data-testid="epics-progress-bar" />
      {progress?.complete === true && (
        <Typography variant="body2" sx={{ color: 'success.main' }} data-testid="epics-complete">
          {progress.completeAt === undefined ? 'Completed' : `Completed ${formatDate(progress.completeAt)}`}
        </Typography>
      )}
      <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
        <Button size="small" variant={pinned ? 'contained' : 'outlined'} disabled={!ready} onClick={onTrack} data-testid="epics-track">
          {pinned ? 'Tracking' : 'Track this epic'}
        </Button>
        <Button size="small" onClick={onOpenQuest} data-testid="epics-open-quest">
          Open in Quests
        </Button>
      </Stack>
    </Panel>
  )
}

/** The items the walkthrough asks for, ticked where the loot history has them. */
export function KeyPieces({ pieces, onOpenLoot }: { pieces: readonly KeyPiece[]; onOpenLoot: (item: string) => void }): JSX.Element | null {
  if (pieces.length === 0) return null
  const held = keyPiecesHeld(pieces)
  return (
    <Panel title={`Key pieces · ${String(held)} of ${String(pieces.length)} looted`} testid="epics-key-pieces">
      <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap">
        {pieces.map((p) => (
          <Chip
            key={p.name}
            size="small"
            variant="outlined"
            label={p.name}
            icon={p.held ? <CheckIcon sx={{ fontSize: 14 }} /> : undefined}
            color={p.held ? 'success' : 'default'}
            onClick={() => onOpenLoot(p.name)}
            data-testid="epics-key-piece"
            data-held={p.held ? 'true' : 'false'}
            sx={{ maxWidth: '100%' }}
          />
        ))}
      </Stack>
    </Panel>
  )
}

function OutLink({ href, testid, children }: { href: string; testid: string; children: ReactNode }): JSX.Element {
  return (
    <Typography variant="body2" component="div">
      <a href={href} target="_blank" rel="noreferrer" data-testid={testid} style={{ color: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        {children}
        <OpenInNewIcon sx={{ fontSize: 14 }} />
      </a>
    </Typography>
  )
}

/** The wiki walkthrough this checklist came from, and the class's eqprogression.com guide. */
export function GuideLinks({ cls, quest }: { cls: ClassName; quest: QuestEntry | null }): JSX.Element {
  const wiki = quest ? wikiPageUrl(quest.page) : undefined
  return (
    <Panel title="Guides" testid="epics-links">
      <Stack spacing={0.5}>
        {wiki !== undefined && (
          <OutLink href={wiki} testid="epics-link-wiki">
            {quest?.page} on eqlwiki.com
          </OutLink>
        )}
        <OutLink href={EPIC_FACTS[cls].guideUrl} testid="epics-link-eqprogression">
          {cls} 1.0 epic guide on eqprogression.com
        </OutLink>
      </Stack>
    </Panel>
  )
}

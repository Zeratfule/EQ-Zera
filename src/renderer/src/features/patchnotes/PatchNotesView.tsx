// PatchNotesView — EQL News: the EverQuest Legends developers' news posts and their patch and
// hotfix notes, in one list.
//
// A list on the left (newest first, as main sends it), the selected post on the right. A filter
// above the list narrows it to News or Patch notes; each row's chip says which it is (News, Patch,
// Hotfix). Opening a post marks it read; the dot on a row and the count on the nav row are main's
// unread answer, so the renderer never counts anything. Main downloads on launch and on "Check
// now"; this view only reads the cache, which is why it opens instantly and works offline.
//
// The view id stays 'patchnotes' (persisted tab, deep links, the notice's "Read"); only the label
// changed.

import { type JSX, useEffect, useState } from 'react'
import { Alert, Box, Button, Chip, Link, List, ListItemButton, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import { noteDay, type NewsFilter, type PatchNoteRow, type PatchNotesView as View } from '@shared/patchNotes'
import type { PatchNoteArticle, PatchNoteKind } from '@shared/patchNotesParse'
import { formatAge, formatDate } from '../../lib/formatDate'
import PatchNoteBody from './PatchNoteBody'
import { loadFilter, loadSelectedNote, rememberFilter, rememberSelectedNote, usePatchNotes } from './usePatchNotes'

const LIST_WIDTH = 300
// A calendar day pinned to noon UTC by `noteDay`, read back in UTC so no time zone moves it.
const DATE_OPTS: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }

const KIND_CHIP: Readonly<Record<PatchNoteKind, { label: string; color: 'primary' | 'warning' | 'success' }>> = {
  news: { label: 'News', color: 'success' },
  patch: { label: 'Patch', color: 'primary' },
  hotfix: { label: 'Hotfix', color: 'warning' }
}

function KindChip({ row }: { row: PatchNoteRow }): JSX.Element {
  const chip = KIND_CHIP[row.kind]
  return (
    <Chip
      size="small"
      variant="outlined"
      color={chip.color}
      label={chip.label}
      data-testid="patchnotes-kind"
      sx={{ height: 18, fontSize: 10, '& .MuiChip-label': { px: 0.75 } }}
    />
  )
}

function UnreadDot(): JSX.Element {
  return (
    <Box
      data-testid="patchnotes-unread-dot"
      sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'primary.main', flexShrink: 0 }}
    />
  )
}

function NoteRow({ row, selected, onPick }: { row: PatchNoteRow; selected: boolean; onPick: (r: PatchNoteRow) => void }): JSX.Element {
  return (
    <ListItemButton
      data-testid="patchnotes-row"
      data-page={row.pageName}
      data-kind={row.kind}
      data-read={row.read ? 'true' : 'false'}
      selected={selected}
      onClick={() => onPick(row)}
      sx={{ alignItems: 'flex-start', gap: 1, py: 1 }}
    >
      <Box sx={{ width: 8, pt: 0.75 }}>{!row.read && <UnreadDot />}</Box>
      <Stack spacing={0.4} sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: row.read ? 400 : 600 }}>
          {row.title}
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center">
          <KindChip row={row} />
          <Typography variant="caption" color="text.secondary">
            {formatDate(noteDay(row.title, row.postedAt), DATE_OPTS)}
          </Typography>
        </Stack>
      </Stack>
    </ListItemButton>
  )
}

/** The selected note's article, re-read when it is first downloaded. */
function useArticle(row: PatchNoteRow | null): PatchNoteArticle | null {
  const [article, setArticle] = useState<PatchNoteArticle | null>(null)
  const pageName = row?.pageName ?? null
  const downloaded = row?.downloaded ?? false
  useEffect(() => {
    let alive = true
    setArticle(null)
    if (pageName === null || !downloaded) return
    void window.eq
      .getPatchNote(pageName)
      .then((a) => {
        if (alive) setArticle(a)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [pageName, downloaded])
  return article
}

function OpenOnSite({ row }: { row: PatchNoteRow }): JSX.Element {
  return (
    <Link href={row.url} target="_blank" rel="noreferrer" variant="body2" data-testid="patchnotes-open-site">
      Open on everquestlegends.com <OpenInNewIcon sx={{ fontSize: 14, verticalAlign: 'text-bottom' }} />
    </Link>
  )
}

function notDownloadedText(row: PatchNoteRow): string {
  if (row.downloaded) return 'Loading...'
  if (row.unreadable) return 'This app could not read this post. Read it on the site; the app will try it again in a few days.'
  return 'Not downloaded yet. It will be on the next check, or read it on the site.'
}

function NoteDetail({ row }: { row: PatchNoteRow }): JSX.Element {
  const article = useArticle(row)
  return (
    <Stack spacing={1.5} data-testid="patchnotes-detail" data-page={row.pageName}>
      <Stack spacing={0.5}>
        <Typography variant="h6" data-testid="patchnotes-detail-title">
          {row.title}
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center">
          <KindChip row={row} />
          <Typography variant="body2" color="text.secondary">
            {formatDate(noteDay(row.title, row.postedAt), DATE_OPTS)}
          </Typography>
          <OpenOnSite row={row} />
        </Stack>
      </Stack>
      {article?.pictures && (
        <Typography variant="caption" color="text.secondary" data-testid="patchnotes-pictures">
          This post has pictures or video. Open it on everquestlegends.com to see them.
        </Typography>
      )}
      {article ? (
        <PatchNoteBody nodes={article.body} />
      ) : (
        <Typography variant="body2" color="text.secondary" data-testid="patchnotes-not-downloaded">
          {notDownloadedText(row)}
        </Typography>
      )}
    </Stack>
  )
}

function statusLine(view: View): string {
  if (view.checking) return 'Checking everquestlegends.com...'
  if (view.lastOkAt === null) return 'Not checked yet'
  return `Checked ${formatAge(view.lastOkAt)}`
}

function Header({ view }: { view: View }): JSX.Element {
  return (
    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flexWrap: 'nowrap' }}>
      <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography variant="h6">EverQuest Legends news and patch notes</Typography>
        <Typography variant="caption" color="text.secondary" data-testid="patchnotes-status">
          {statusLine(view)}
        </Typography>
      </Stack>
      <Button
        size="small"
        variant="text"
        disabled={view.unread === 0}
        data-testid="patchnotes-mark-all"
        onClick={() => void window.eq.markPatchNoteRead(null)}
      >
        Mark all read
      </Button>
      <Button
        size="small"
        variant="outlined"
        disabled={view.checking || !view.available}
        data-testid="patchnotes-check"
        onClick={() => void window.eq.checkPatchNotes()}
      >
        Check now
      </Button>
    </Stack>
  )
}

function EmptyState({ view }: { view: View }): JSX.Element {
  let text = 'No news or patch notes saved yet. Check now to download them.'
  if (!view.available) text = 'News and patch notes are not available in this build.'
  else if (view.checking) text = 'Downloading the news and patch notes...'
  return (
    <Typography variant="body2" color="text.secondary" data-testid="patchnotes-empty" sx={{ p: 2 }}>
      {text}
    </Typography>
  )
}

/** Which row is on screen: the remembered one if the filter shows it, else the newest shown. */
function pickRow(rows: readonly PatchNoteRow[], selected: string | null): PatchNoteRow | null {
  return rows.find((r) => r.pageName === selected) ?? rows[0] ?? null
}

const FILTERS: readonly { value: NewsFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'news', label: 'News' },
  { value: 'notes', label: 'Patch notes' }
]

function FilterBar({ view, filter, onChange }: { view: View; filter: NewsFilter; onChange: (f: NewsFilter) => void }): JSX.Element {
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={filter}
      onChange={(_e, v: NewsFilter | null) => {
        if (v !== null) onChange(v)
      }}
      data-testid="patchnotes-filter"
      sx={{ alignSelf: 'flex-start' }}
    >
      {FILTERS.map((f) => {
        const unread = view.lists[f.value].unread
        return (
          <ToggleButton key={f.value} value={f.value} data-testid={`patchnotes-filter-${f.value}`} sx={{ px: 1.5, py: 0.25, textTransform: 'none' }}>
            {f.label}
            {unread > 0 ? ` (${String(unread)})` : ''}
          </ToggleButton>
        )
      })}
    </ToggleButtonGroup>
  )
}

function NotesPanes({ view }: { view: View }): JSX.Element {
  const [selected, setSelected] = useState<string | null>(loadSelectedNote)
  const [filter, setFilter] = useState<NewsFilter>(loadFilter)
  const rows = view.lists[filter].rows
  const row = pickRow(rows, selected)
  const rowName = row?.pageName ?? null
  const rowRead = row?.read ?? true
  // Whatever is on screen has been read - including the note the tab opened on.
  useEffect(() => {
    if (rowName !== null && !rowRead) void window.eq.markPatchNoteRead(rowName)
  }, [rowName, rowRead])
  const onPick = (r: PatchNoteRow): void => {
    setSelected(r.pageName)
    rememberSelectedNote(r.pageName)
  }
  const onFilter = (f: NewsFilter): void => {
    setFilter(f)
    rememberFilter(f)
  }
  return (
    <Stack direction="row" spacing={2} sx={{ flexGrow: 1, minHeight: 0 }}>
      <Stack spacing={1} sx={{ width: LIST_WIDTH, flexShrink: 0, minHeight: 0 }}>
        <FilterBar view={view} filter={filter} onChange={onFilter} />
        <Paper variant="outlined" sx={{ flexGrow: 1, minHeight: 0, overflow: 'auto', overscrollBehavior: 'contain' }}>
          <List dense disablePadding data-testid="patchnotes-list">
            {rows.map((r) => (
              <NoteRow key={r.pageName} row={r} selected={r.pageName === rowName} onPick={onPick} />
            ))}
          </List>
        </Paper>
      </Stack>
      <Paper variant="outlined" sx={{ flexGrow: 1, minWidth: 0, overflow: 'auto', overscrollBehavior: 'contain', p: 2.5 }}>
        {row ? (
          <NoteDetail row={row} />
        ) : (
          <Typography variant="body2" color="text.secondary" data-testid="patchnotes-filter-empty">
            Nothing saved in this section yet. Check now to download it.
          </Typography>
        )}
      </Paper>
    </Stack>
  )
}

export default function PatchNotesView(): JSX.Element {
  const view = usePatchNotes()
  return (
    <Stack spacing={1.5} sx={{ height: '100%', minHeight: 0 }} data-testid="patchnotes-view">
      {view && <Header view={view} />}
      {view?.error && (
        <Alert severity="warning" variant="outlined" data-testid="patchnotes-error">
          {view.error}
        </Alert>
      )}
      {view && view.rows.length > 0 ? <NotesPanes view={view} /> : view && <EmptyState view={view} />}
    </Stack>
  )
}

// items/ItemsResults.tsx — the Items tab's result list: fixed-height rows, windowed
// (lib/useWindowedRows), inside the tab's own scroll box so a long answer never grows the page.
//
// EVERY ROW IS TWO LINES THAT ELLIPSIZE. Name and key numbers on top, kind and source beneath;
// the text cells are `minWidth: 0`, so a narrow pane clips words rather than scrolling sideways.

import { type JSX, useLayoutEffect, useRef } from 'react'
import { Box, ButtonBase, Typography } from '@mui/material'
import type { ItemBrowseRow } from '@shared/itemBrowse'
import { EQ_ITEM_COLORS, itemIconUrl } from '../../lib/ItemWindow'
import { useWindowedRows } from '../../lib/useWindowedRows'
import { itemSourceText, itemStatsText, itemTypeText } from './itemRowText'

/** One row's height (px) — the number the windowing hook is handed. */
const ROW_HEIGHT = 50
const ICON = 26

const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } as const

function ItemRow({ row, onOpen }: { row: ItemBrowseRow; onOpen: (name: string) => void }): JSX.Element {
  const stats = itemStatsText(row)
  const source = itemSourceText(row)
  const type = itemTypeText(row)
  return (
    <ButtonBase
      onClick={() => onOpen(row.name)}
      data-testid="items-row"
      data-item={row.name}
      data-category={row.category}
      data-weapon={row.weapon ?? ''}
      title={source === '' ? type : `${type}\n${source}`}
      sx={{
        height: ROW_HEIGHT,
        width: '100%',
        display: 'grid',
        gridTemplateColumns: `${String(ICON)}px minmax(0, 1fr)`,
        columnGap: 1,
        alignItems: 'center',
        justifyItems: 'start',
        px: 1,
        textAlign: 'left',
        borderBottom: 1,
        borderColor: 'divider',
        '&:hover': { bgcolor: 'action.hover' }
      }}
    >
      <Box sx={{ width: ICON, height: ICON }}>
        {row.iconId !== undefined && (
          <Box
            component="img"
            src={itemIconUrl(row.iconId)}
            alt=""
            onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
              e.currentTarget.style.visibility = 'hidden'
            }}
            sx={{ width: ICON, height: ICON, imageRendering: 'pixelated' }}
          />
        )}
      </Box>
      <Box sx={{ minWidth: 0, width: '100%' }}>
        <Box sx={{ display: 'flex', gap: 1, minWidth: 0, alignItems: 'baseline' }}>
          <Typography variant="body2" sx={{ ...ellipsis, flex: 1, color: EQ_ITEM_COLORS.name, fontWeight: 600 }}>
            {row.name}
          </Typography>
          {stats !== '' && (
            <Typography variant="caption" color="text.secondary" sx={{ ...ellipsis, flexShrink: 1, maxWidth: '45%' }}>
              {stats}
            </Typography>
          )}
        </Box>
        <Typography variant="caption" component="div" color="text.secondary" sx={ellipsis}>
          {source === '' ? type : `${type} · ${source}`}
          {row.eraTag !== undefined && (
            <Box component="span" sx={{ color: 'text.disabled' }}>
              {` · ${row.eraTag}`}
            </Box>
          )}
        </Typography>
      </Box>
    </ButtonBase>
  )
}

export default function ItemsResults({
  rows,
  onOpen
}: {
  rows: readonly ItemBrowseRow[]
  onOpen: (name: string) => void
}): JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null)
  // A NEW ANSWER STARTS AT ITS TOP. Each query returns a fresh array, so its identity is the
  // signal; keeping the old offset would open a narrowed list somewhere in its middle (or past
  // its end). The scroll listener then hands the window hook the new offset.
  useLayoutEffect(() => {
    if (scrollRef.current !== null) scrollRef.current.scrollTop = 0
  }, [rows])
  const win = useWindowedRows({ count: rows.length, rowHeight: ROW_HEIGHT, scrollRef })
  return (
    <Box
      ref={scrollRef}
      data-testid="items-list"
      sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', border: 1, borderColor: 'divider', borderRadius: 1 }}
    >
      <div style={{ height: win.topPad }} />
      {rows.slice(win.start, win.end).map((row) => (
        <ItemRow key={row.key} row={row} onOpen={onOpen} />
      ))}
      <div style={{ height: win.bottomPad }} />
    </Box>
  )
}

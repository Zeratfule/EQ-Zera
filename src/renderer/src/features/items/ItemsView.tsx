// items/ItemsView.tsx — THE ITEMS TAB: a general lookup over every item page in the committed
// corpus. Type a name, or narrow by category, slot, weapon type, class, race and era; click a row
// for the item window (the Loot drill-down's dialog, with its +N projection slider).
//
// WHY ITS OWN TAB AND NOT A MODE OF GEAR. The Gear tab is a comparison table over the EQUIPPABLE
// subset, scaled to a plus-state and narrowed to your class combo; a third of the corpus (bags,
// food, quest pieces, tradeskill parts) is not in it by design. A lookup asks a different question
// over all of it, so it reuses the parts — slot/class/weapon vocabularies, the item dialog, the
// windowing hook, the remembered-form hook — and not the table.
//
// MAIN RUNS THE SEARCH (ruling 4): this view sends the form and draws the rows it gets back.
// Both the text and the dropdowns are remembered for the session (gear/areaMemory.ts), so leaving
// the tab and coming back restores the question.

import { type JSX, useCallback, useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import {
  EMPTY_ITEM_FILTERS,
  hasItemFilters,
  pruneItemFilters,
  sanitizeItemFilters,
  type ItemBrowseResult
} from '@shared/itemBrowse'
import { useRemembered, useRememberedSearch } from '../gear/useAreaMemory'
import { ItemDrillDown } from '../mobs/MobDropRow'
import ItemsFilterBar from './ItemsFilterBar'
import ItemsResults from './ItemsResults'
import { useItemBrowse, useItemFacets } from './useItemBrowse'

const count = (n: number): string => n.toLocaleString('en-US')

function summaryText(result: ItemBrowseResult | null, pending: boolean, failed: boolean): string {
  if (failed) return 'The item database did not answer. Leave the tab and come back to retry.'
  if (result === null) return 'Loading the item database…'
  if (result.total === 0) return pending ? 'Searching…' : 'No items match. Try fewer words or clear a filter.'
  const head = `${count(result.total)} item${result.total === 1 ? '' : 's'}`
  if (result.rows.length < result.total) return `${head}, showing the first ${count(result.rows.length)}. Narrow it down to see the rest.`
  return head
}

export default function ItemsView(): JSX.Element {
  const [text, setText] = useRememberedSearch('eq.items.search')
  const [stored, setFilters] = useRemembered('eq.items.filters', sanitizeItemFilters)
  const { facets, failed: facetsFailed } = useItemFacets()
  // A remembered pick the options no longer offer reads as "any", and the query waits for the
  // options so it never goes out carrying one. The pruned form is what the next change writes
  // back (no effect writes storage — the areaMemory rule).
  const filters = useMemo(() => (facets === null ? stored : pruneItemFilters(stored, facets)), [stored, facets])
  const query = useMemo(() => (facets === null ? null : { ...filters, text }), [facets, filters, text])
  const { result, pending, failed } = useItemBrowse(query)
  const [open, setOpen] = useState<string | null>(null)
  const active = text.trim() !== '' || hasItemFilters(filters)
  const onClear = useCallback(() => {
    setText('')
    setFilters({ ...EMPTY_ITEM_FILTERS })
  }, [setText, setFilters])

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, minWidth: 0 }} data-testid="items-view">
      <ItemsFilterBar
        text={text}
        setText={setText}
        filters={filters}
        setFilters={setFilters}
        facets={facets}
        active={active}
        onClear={onClear}
      />
      <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, flexShrink: 0 }} data-testid="items-summary">
        {summaryText(result, pending, failed || facetsFailed)}
      </Typography>
      <ItemsResults rows={result?.rows ?? []} onOpen={setOpen} />
      {facets !== null && (
        <Typography variant="caption" color="text.disabled" sx={{ mt: 0.5, flexShrink: 0 }} data-testid="items-footer">
          {`${count(facets.total)} items from the EQ Legends wiki, read ${facets.scrapedAt.slice(0, 10)}. Click any row for the full item window.`}
        </Typography>
      )}
      {open !== null && <ItemDrillDown item={open} onClose={() => setOpen(null)} />}
    </Box>
  )
}

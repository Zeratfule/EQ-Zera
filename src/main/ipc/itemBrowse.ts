// IPC: the ITEMS tab's two doors — the dropdown options, and one query.
//
// LAZY + MEMOIZED, the planner.ts shape: the index is built on the first ask and kept for the life
// of the process (committed bytes cannot change while the app runs). The query argument is
// untrusted and goes through `sanitizeItemQuery`; nothing here rejects.

import { ipcMain } from 'electron'
import {
  ITEM_BROWSE_FACETS_CHANNEL,
  ITEM_BROWSE_QUERY_CHANNEL,
  sanitizeItemQuery,
  type ItemBrowseFacets,
  type ItemBrowseResult
} from '../../shared/itemBrowse'
import type { ItemDbFile } from '../itemsDb'
import { buildItemBrowseIndex, type ItemBrowseIndex } from '../itemBrowseIndex'
import { itemBrowseFacets, queryItemBrowse } from '../itemBrowseQuery'
// The same committed corpus itemLookup.ts reads, from its file on first use (data/bundledJson.ts).
import { bundledJson } from '../data/bundledJson'

let index: ItemBrowseIndex | null = null
let facets: ItemBrowseFacets | null = null

function browseIndex(): ItemBrowseIndex {
  index ??= buildItemBrowseIndex((bundledJson('items') as ItemDbFile))
  return index
}

export function registerItemBrowseIpc(): void {
  ipcMain.handle(ITEM_BROWSE_FACETS_CHANNEL, (): ItemBrowseFacets => {
    facets ??= itemBrowseFacets(browseIndex())
    return facets
  })
  ipcMain.handle(
    ITEM_BROWSE_QUERY_CHANNEL,
    (_e, query: unknown): ItemBrowseResult => queryItemBrowse(browseIndex(), sanitizeItemQuery(query))
  )
}

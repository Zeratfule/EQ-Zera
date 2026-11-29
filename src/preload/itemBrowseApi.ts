// itemBrowseApi.ts — the Items tab's slice of the bridge (split out for file mass, the craftApi.ts
// pattern). Both reads run over committed bytes in main and never reject.

import { ipcRenderer } from 'electron'
import {
  ITEM_BROWSE_FACETS_CHANNEL,
  ITEM_BROWSE_QUERY_CHANNEL,
  type ItemBrowseFacets,
  type ItemBrowseQuery,
  type ItemBrowseResult
} from '../shared/itemBrowse'

export const itemBrowseApi = {
  /** Every dropdown's options with counts. Fixed for the life of the app — fetch once. */
  itemBrowseFacets: (): Promise<ItemBrowseFacets> => ipcRenderer.invoke(ITEM_BROWSE_FACETS_CHANNEL),
  /** One query over every item page: the exact total and the first rows, in display order. */
  itemBrowseQuery: (query: ItemBrowseQuery): Promise<ItemBrowseResult> => ipcRenderer.invoke(ITEM_BROWSE_QUERY_CHANNEL, query)
}

// itemBrowseApi.ts — the Items tab's slice of the bridge, folded together with the Crafting tab's
// (`craftApi.ts`) as ONE spread: both are reads over the committed item corpus, and
// `src/preload/index.ts` sits at the 400-code-line ceiling, where the house rule is to split
// rather than to ratchet. Both reads run in main and never reject.

import { ipcRenderer } from 'electron'
import {
  ITEM_BROWSE_FACETS_CHANNEL,
  ITEM_BROWSE_QUERY_CHANNEL,
  type ItemBrowseFacets,
  type ItemBrowseQuery,
  type ItemBrowseResult
} from '../shared/itemBrowse'
import { craftApi } from './craftApi'

export const itemBrowseApi = {
  /** Every dropdown's options with counts. Fixed for the life of the app — fetch once. */
  itemBrowseFacets: (): Promise<ItemBrowseFacets> => ipcRenderer.invoke(ITEM_BROWSE_FACETS_CHANNEL),
  /** One query over every item page: the exact total and the first rows, in display order. */
  itemBrowseQuery: (query: ItemBrowseQuery): Promise<ItemBrowseResult> => ipcRenderer.invoke(ITEM_BROWSE_QUERY_CHANNEL, query)
}

/** The committed-corpus reads the bridge spreads in: Crafting's recipe index and the Items lookup. */
export const corpusApi = { ...craftApi, ...itemBrowseApi }

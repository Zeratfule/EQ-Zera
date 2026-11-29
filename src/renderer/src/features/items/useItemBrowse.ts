// items/useItemBrowse.ts — the Items tab's two reads: the dropdown options (once per window) and
// the query (re-asked as the form changes, debounced, latest answer wins).
//
// Main runs the search (src/main/itemBrowseQuery.ts); this hook only decides WHEN to ask and
// drops an answer that arrives after a newer question was sent.

import { useEffect, useRef, useState } from 'react'
import type { ItemBrowseFacets, ItemBrowseQuery, ItemBrowseResult } from '@shared/itemBrowse'

/** How long typing must pause before the query goes out. Dropdown changes go out at once. */
export const ITEM_QUERY_DEBOUNCE_MS = 120

let facetsPromise: Promise<ItemBrowseFacets> | null = null

/** The options, fetched once per window and shared by every mount. */
export function useItemFacets(): ItemBrowseFacets | null {
  const [facets, setFacets] = useState<ItemBrowseFacets | null>(null)
  useEffect(() => {
    let alive = true
    facetsPromise ??= window.eq.itemBrowseFacets()
    void facetsPromise.then((f) => {
      if (alive) setFacets(f)
    })
    return () => {
      alive = false
    }
  }, [])
  return facets
}

export interface ItemBrowseState {
  result: ItemBrowseResult | null
  /** a question is out and the rows on screen answer an older one */
  pending: boolean
}

/**
 * The answer to `query`. When the only change since the last ask is the typed text, the ask waits
 * `ITEM_QUERY_DEBOUNCE_MS` (a keystroke is usually followed by another); any dropdown change, and
 * the first ask on mount, goes out at once.
 */
export function useItemBrowse(query: ItemBrowseQuery): ItemBrowseState {
  const [result, setResult] = useState<ItemBrowseResult | null>(null)
  const [pending, setPending] = useState(true)
  const seq = useRef(0)
  const lastFilters = useRef<string | null>(null)
  const { text, ...filters } = query
  const filterKey = JSON.stringify(filters)

  useEffect(() => {
    const ask = ++seq.current
    setPending(true)
    const typedOnly = lastFilters.current === filterKey
    lastFilters.current = filterKey
    const send = (): void => {
      void window.eq.itemBrowseQuery({ ...(JSON.parse(filterKey) as Omit<ItemBrowseQuery, 'text'>), text }).then((r) => {
        if (ask !== seq.current) return
        setResult(r)
        setPending(false)
      })
    }
    if (!typedOnly) {
      send()
      return
    }
    const timer = window.setTimeout(send, ITEM_QUERY_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [text, filterKey])

  return { result, pending }
}

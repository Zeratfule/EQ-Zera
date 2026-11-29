// items/useItemBrowse.ts — the Items tab's two reads: the dropdown options (once per window) and
// the query (re-asked as the form changes, debounced, latest answer wins).
//
// Main runs the search (src/main/itemBrowseQuery.ts); this hook only decides WHEN to ask and
// drops an answer that arrives after a newer question was sent. Neither read rejects by design;
// if one ever does, the tab says so rather than spinning forever.

import { useEffect, useRef, useState } from 'react'
import type { ItemBrowseFacets, ItemBrowseQuery, ItemBrowseResult } from '@shared/itemBrowse'

/** How long typing must pause before the query goes out. Dropdown changes go out at once. */
export const ITEM_QUERY_DEBOUNCE_MS = 120

let facetsPromise: Promise<ItemBrowseFacets> | null = null

export interface ItemFacetsState {
  facets: ItemBrowseFacets | null
  failed: boolean
}

/** The options, fetched once per window and shared by every mount. A failed fetch is retried
 *  on the next mount rather than cached. */
export function useItemFacets(): ItemFacetsState {
  const [state, setState] = useState<ItemFacetsState>({ facets: null, failed: false })
  useEffect(() => {
    let alive = true
    facetsPromise ??= window.eq.itemBrowseFacets()
    facetsPromise.then(
      (facets) => {
        if (alive) setState({ facets, failed: false })
      },
      () => {
        facetsPromise = null
        if (alive) setState({ facets: null, failed: true })
      }
    )
    return () => {
      alive = false
    }
  }, [])
  return state
}

export interface ItemBrowseState {
  result: ItemBrowseResult | null
  /** a question is out and the rows on screen answer an older one */
  pending: boolean
  /** the newest question failed to come back */
  failed: boolean
}

/**
 * The answer to `query`, or nothing asked while `query` is null (the options have not arrived, so
 * a remembered pick cannot be checked yet). When the only change since the last ask is the typed
 * text, the ask waits `ITEM_QUERY_DEBOUNCE_MS`; any dropdown change, and the first ask, goes out
 * at once.
 */
export function useItemBrowse(query: ItemBrowseQuery | null): ItemBrowseState {
  const [result, setResult] = useState<ItemBrowseResult | null>(null)
  const [pending, setPending] = useState(true)
  const [failed, setFailed] = useState(false)
  const seq = useRef(0)
  const lastFilters = useRef<string | null>(null)
  const text = query?.text ?? ''
  const filterKey = query === null ? null : JSON.stringify({ ...query, text: undefined })

  useEffect(() => {
    if (filterKey === null) return
    const ask = ++seq.current
    setPending(true)
    const typedOnly = lastFilters.current === filterKey
    lastFilters.current = filterKey
    const send = (): void => {
      const filters = JSON.parse(filterKey) as Omit<ItemBrowseQuery, 'text'>
      window.eq.itemBrowseQuery({ ...filters, text }).then(
        (r) => {
          if (ask !== seq.current) return
          setResult(r)
          setFailed(false)
          setPending(false)
        },
        () => {
          if (ask !== seq.current) return
          setFailed(true)
          setPending(false)
        }
      )
    }
    if (!typedOnly) {
      send()
      return
    }
    const timer = window.setTimeout(send, ITEM_QUERY_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [text, filterKey])

  return { result, pending, failed }
}

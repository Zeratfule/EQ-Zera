// itemRedirects.ts - RENAMED ITEM PAGES. The wiki renames a page ("Blizzent's Fang" became
// "Blizzent`s Fang") and leaves a redirect, while the mob and quest pages that link it keep the old
// title. On 2027-01-01 that was 164 item pages: read by title alone, every such link stopped being an
// item. `redirects` maps the old title, lowercased, to the page it now reaches.
//
// Written by scripts/fetch-item-redirects.mts into the committed quest cache, because the quest
// health gate rebuilds the catalog offline and has to read names the way the scrape did.

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REDIRECTS_PATH = join(dirname(fileURLToPath(import.meta.url)), 'cache', 'quests', 'item-redirects.json')

export interface ItemNames {
  /** Is this title an item page, by its own name or an old one? */
  isItem: (title: string) => boolean
  /** The item page's present title. */
  current: (title: string) => string
  /** A list of names, each current, each once, in order. */
  currentAll: (titles: readonly string[]) => string[]
}

const fold = (title: string): string => title.toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim()

export function itemNames(isPage: (title: string) => boolean, redirects: Readonly<Record<string, string>>): ItemNames {
  // A title that is itself a page is never followed, and a redirect counts only onto an item page.
  const target = (title: string): string | undefined => {
    const to = isPage(title) ? undefined : redirects[fold(title)]
    return to !== undefined && isPage(to) ? to : undefined
  }
  const current = (title: string): string => target(title) ?? title
  return {
    isItem: (title) => isPage(title) || target(title) !== undefined,
    current,
    currentAll: (titles) => [...new Map(titles.map(current).map((t) => [fold(t), t])).values()]
  }
}

export function loadRedirects(path: string = REDIRECTS_PATH): Record<string, string> {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>) : {}
}

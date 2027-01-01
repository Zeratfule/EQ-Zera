// fetch-item-redirects.mts - every redirect on eqlwiki.com that lands on an item page
// (scripts/sources/itemRedirects.ts says why). `npm run refresh:data` runs it after the items.
//
// Asked from the item's side, 50 pages a request at one request a second: the wiki will not list all
// redirects together with where they lead.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ItemDbFile } from '../src/main/itemsDb'
import { REDIRECTS_PATH } from './sources/itemRedirects'
import { withWikiKey } from './sources/wikiKey'

const API = 'https://eqlwiki.com/api.php'
const UA = 'eq-zera data refresh'
const ITEMS = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'main', 'data', 'items.json')
const BATCH = 50
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Reply {
  error?: { code: string }
  continue?: Record<string, string>
  query?: { pages?: { title: string; redirects?: { title: string }[] }[] }
}

async function ask(more: Record<string, string>): Promise<Reply> {
  const params = { action: 'query', prop: 'redirects', rdprop: 'title', rdnamespace: '0', rdlimit: '500', maxlag: '5', format: 'json', formatversion: '2' }
  const url = `${API}?${new URLSearchParams({ ...params, ...more }).toString()}`
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, withWikiKey(url, { headers: { 'User-Agent': UA } }))
    const reply = res.ok ? ((await res.json()) as Reply) : { error: { code: `HTTP ${String(res.status)}` } }
    if (reply.error === undefined) return reply
    if (attempt === 4) throw new Error(`redirects: ${reply.error.code}`)
    await sleep(Number(res.headers.get('retry-after') ?? 5) * 1000)
  }
}

const items = Object.values((JSON.parse(readFileSync(ITEMS, 'utf8')) as ItemDbFile).items)
const pages = [...new Set(items.map((e) => e.page))]
const out = new Map<string, string>()
for (let i = 0; i < pages.length; i += BATCH) {
  let more: Record<string, string> | undefined = {}
  while (more !== undefined) {
    const reply: Reply = await ask({ titles: pages.slice(i, i + BATCH).join('|'), ...more })
    const found = (reply.query?.pages ?? []).flatMap((p) => (p.redirects ?? []).map((from) => [from.title, p.title]))
    for (const [from, to] of found) out.set(from.toLowerCase(), to)
    more = reply.continue
    await sleep(1000)
  }
}
if (out.size === 0) throw new Error('redirects: the wiki answered with none that reach an item')
writeFileSync(REDIRECTS_PATH, `${JSON.stringify(Object.fromEntries([...out].sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`)
console.log(`Item redirects: ${String(out.size)} old titles for ${String(pages.length)} item pages`)

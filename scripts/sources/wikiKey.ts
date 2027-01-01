// wikiKey.ts - THE EQLWIKI API KEY, for the scripts that refresh the committed data.
//
// Since 2026-12-31 eqlwiki.com refuses API reads without one (403 `eql-key-required`). The key is a
// person's, so it lives in their home folder and never in this repo, a log or a URL: this reads
// `~/.eqzera-wiki-key.txt` (or the file `EQL_WIKI_KEY_FILE` names) and puts it in a header, for
// eqlwiki.com over HTTPS and no other host. A redirect is refused rather than followed with it.
//
// SCRIPTS ONLY. Nothing under src/ may import this: the wiki's terms forbid shipping a shared key.

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const KEY_FILE = process.env.EQL_WIKI_KEY_FILE ?? join(homedir(), '.eqzera-wiki-key.txt')
let key: string | null = null

function wikiKey(): string {
  if (key !== null) return key
  try {
    key = readFileSync(KEY_FILE, 'utf8').trim()
  } catch {
    key = ''
  }
  if (!key || /\s/.test(key)) {
    key = null
    throw new Error(`no usable eqlwiki API key in ${KEY_FILE}: create one at https://eqlwiki.com/Special:ApiKeys and save it there`)
  }
  return key
}

/** `init` for a request to `url`, carrying the key when, and only when, it goes to eqlwiki.com. */
export function withWikiKey(url: string, init: RequestInit = {}): RequestInit {
  const to = new URL(url)
  if (to.protocol !== 'https:' || to.hostname !== 'eqlwiki.com') return init
  return { ...init, redirect: 'error', headers: { ...(init.headers as Record<string, string>), 'X-EQL-App-Key': wikiKey() } }
}

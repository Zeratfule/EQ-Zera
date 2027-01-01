/** keep-item-names.mts - applies scripts/sources/keepItemNames.ts to items.json. Offline; refresh-data runs it after the redirects. */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ItemDbFile } from '../src/main/itemsDb'
import { loadRedirects } from './sources/itemRedirects'
import { keepItemNames } from './sources/keepItemNames'

const ROOT = join(import.meta.dirname, '..')
const ITEMS = 'src/main/data/items.json'
const committed = JSON.parse(execFileSync('git', ['show', `HEAD:${ITEMS}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })) as ItemDbFile
const db = JSON.parse(readFileSync(join(ROOT, ITEMS), 'utf8')) as ItemDbFile
const items = keepItemNames(db.items, committed.items, loadRedirects())
writeFileSync(join(ROOT, ITEMS), JSON.stringify({ ...db, items }), 'utf8')
const lost = Object.keys(committed.items).filter((k) => !(k in items))
console.log(`Item names: ${String(Object.keys(db.items).length)} -> ${String(Object.keys(items).length)} keys; ${String(lost.length)} committed names still answer nothing`)
if (lost.length > 0) console.log(`  ${lost.join(', ')}`)

/**
 * eqlwiki `Alternate_Advancement` wikitext → AA catalog entries (scripts/gen-aa-catalog.mts).
 *
 * Pure functions over already-fetched wikitext: no network, no disk (the classWiki.ts split — the
 * `gen-*` entry point owns politeness, caching and output).
 *
 * THE PAGE'S SHAPES, MEASURED on the 2026-11-23 revision:
 *   - four sections: `== General AAs ==`, `== Archetype AAs ==`, `=== <Class> Class AAs ===` (one
 *     per class, under `== Class AAs ==`) and `== Special AAs ==`;
 *   - rows are `| Name || Ranks || Cost || Description` on one line, EXCEPT a few written one cell
 *     per line (Full Potential, Point Blank Fire, Widened Perception) and one whose description runs
 *     onto a second line after a `<br>` (Innate Camouflage) — the tokenizer reads all three;
 *   - costs are `3/6/9` per rank, `?` for an unknown rank, `1 for all ranks`, or a lone `0` on a
 *     multi-rank AA (the Unbound line: granted free at levels 12/30/50);
 *   - requirements live in the description: `Requirements: Level 50, Divine Aura at Level 1.`,
 *     `Level 12/30/50` (per rank), `Requires Critical Affliction rank 1/2/3`;
 *   - since the 2026-12-15 patch raised the caps, a row whose high ranks are only partly known scopes
 *     its text: costs as `2/4/6/8 <small>Ranks 1–4</small>` or `16 <small>(Rank 8)</small>`, and the
 *     description as `''Ranks 1–3''<br>… ''Rank 8''<br>…`, each scope with its own Requirements. A
 *     rank no scope covers is UNKNOWN (null), never the neighbouring scope's figure. The scope stays
 *     in the description as `Ranks 1–3: …`, which shared/aaPotency.ts reads;
 *   - the Special table's columns are rank VALUES, not costs (Special AAs are granted by
 *     reincarnation or by achievements, never bought), plus an activated-ability column on the
 *     class rows;
 *   - the race reincarnation rows are titled `Class Reincarnation: Barbarian` on the wiki and
 *     `Race Reincarnation: Barbarian` in the client (dbstr_us.txt ids 26100-26148) — the client's
 *     spelling wins and the wiki's is kept as `wikiName`.
 * Anything the parser cannot read is kept, with the reason in `issues`, never dropped.
 */
import type { AaCatalogEntry, AaGrant, AaPrereq, AaRequirements, AaSection } from '../../src/shared/aaCatalog'
import type { ClassAbbr } from '../../src/shared/classCombo'

const CLASS_ABBR: Record<string, ClassAbbr> = {
  bard: 'BRD',
  beastlord: 'BST',
  berserker: 'BER',
  cleric: 'CLR',
  druid: 'DRU',
  enchanter: 'ENC',
  magician: 'MAG',
  monk: 'MNK',
  necromancer: 'NEC',
  paladin: 'PAL',
  ranger: 'RNG',
  rogue: 'ROG',
  'shadow knight': 'SHD',
  shaman: 'SHM',
  warrior: 'WAR',
  wizard: 'WIZ'
}

/**
 * Wiki spellings the client does not use, each MEASURED against dbstr_us.txt (2026-11-23): the
 * client's name is what the log prints, so it is the name kept. Never fuzzy — a new mismatch shows
 * up in tests/aaCatalogClient.test.mts and is added here by hand, with its evidence.
 */
const WIKI_RENAMES: Record<string, string> = {
  // dbstr 54^1^Unbound Strikethrough (beside the rest of the Unbound line, 50-60).
  'Unbounded Strikethrough': 'Unbound Strikethrough',
  // dbstr 13^1^Warriors Endurance (no apostrophe).
  "Warrior's Endurance": 'Warriors Endurance',
  // dbstr 26200^1^Reincarnation: Class Completionist (re-measured 2026-12-08, Rulers of Kunark: the
  // client split the one Completionist into Class (26200, melee damage) and Race (26203, max hit
  // points) Completionist; the wiki row still reads `Reincarnation: Completionist` and describes
  // the class one, so that is the name it maps to).
  'Reincarnation: Completionist': 'Reincarnation: Class Completionist',
  // dbstr 399^1^Trickster's Misdirection (the 2026-12-15 patch added the apostrophe; the wiki row and
  // the pre-patch client both read `Tricksters Misdirection`).
  'Tricksters Misdirection': "Trickster's Misdirection"
}

export interface AaSectionBlock {
  section: AaSection
  cls?: ClassAbbr
  body: string
}

/** Wiki markup down to display text. `<br>` becomes a space; struck text keeps its words. */
export function cleanText(s: string): string {
  return s
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The page cut into its AA sections, in page order. */
export function aaSections(wt: string): AaSectionBlock[] {
  const heads = [...wt.matchAll(/^(==+)\s*(.+?)\s*\1\s*$/gm)]
  const out: AaSectionBlock[] = []
  heads.forEach((h, i) => {
    const body = wt.slice(h.index + h[0].length, i + 1 < heads.length ? heads[i + 1].index : wt.length)
    const title = h[2].toLowerCase()
    const cls = /^(.+) class aas$/.exec(title)
    if (cls && h[1] === '===') {
      const abbr = CLASS_ABBR[cls[1]] as ClassAbbr | undefined
      if (abbr) out.push({ section: 'class', cls: abbr, body })
    } else if (title === 'general aas') out.push({ section: 'general', body })
    else if (title === 'archetype aas') out.push({ section: 'archetype', body })
    else if (title === 'special aas') out.push({ section: 'special', body })
  })
  return out
}

/**
 * The data rows of a section's table as raw cells. A line starting `|` opens cells (`||` splits
 * several on one line); any other non-header line continues the cell above it.
 */
export function tableRowCells(body: string): string[][] {
  const start = body.indexOf('{|')
  const end = body.indexOf('\n|}')
  if (start < 0) return []
  const table = body.slice(start, end < 0 ? body.length : end)
  const rows: string[][] = []
  for (const chunk of table.split(/\n\|-[^\n]*/).slice(1)) {
    const cells: string[] = []
    for (const line of chunk.split('\n')) {
      if (line.startsWith('|')) cells.push(...line.slice(1).split('||').map((c) => c.replace(/^\|/, '').trim()))
      else if (line.trim() !== '' && !line.startsWith('!') && cells.length > 0) cells[cells.length - 1] += `\n${line.trim()}`
    }
    if (cells.length > 0) rows.push(cells)
  }
  return rows
}

const COST_SPAN = /([\d?]+(?:\/[\d?]+)*)\s*\(?Ranks?\s+(\d+)(?:\s*[–-]\s*(\d+))?\)?\s*/gi

/** Costs written per span (`2/4/6 Ranks 1–3 16 (Rank 8)`), or null when the cell is not that shape. */
function scopedCosts(text: string, ranks: number, issues: string[]): (number | null)[] | null {
  const spans = [...text.matchAll(COST_SPAN)]
  if (spans.length === 0 || text.replace(COST_SPAN, '').trim() !== '') return null
  const out = Array.from({ length: ranks }, (): number | null => null)
  for (const m of spans) {
    const from = Number(m[2])
    const to = m[3] === undefined ? from : Number(m[3])
    const list = numbers(m[1])
    if (to > ranks || (list.length !== 1 && list.length !== to - from + 1)) {
      issues.push(`cost not read: "${m[0].trim()}"`)
      continue
    }
    for (let r = from; r <= to; r++) out[r - 1] = list[list.length === 1 ? 0 : r - from]
  }
  return out
}

/** Per-rank costs from the Cost cell. Unknown ranks are null; every surprise is an issue. */
export function parseCosts(cell: string, ranks: number, issues: string[]): (number | null)[] {
  const text = cleanText(cell)
  const all = /^(\d+) for all ranks$/i.exec(text)
  if (all) return Array.from({ length: ranks }, () => Number(all[1]))
  const scoped = scopedCosts(text, ranks, issues)
  if (scoped) return scoped
  const parts = text.split('/').map((p) => p.trim())
  if (parts.length === 1 && parts[0] === '0') return Array.from({ length: ranks }, () => 0)
  const costs = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : null))
  if (parts.some((p) => p !== '?' && !/^\d+$/.test(p))) issues.push(`cost not read: "${text}"`)
  if (costs.length !== ranks) issues.push(`cost lists ${String(costs.length)} ranks of ${String(ranks)}: "${text}"`)
  return Array.from({ length: ranks }, (_v, i) => costs[i] ?? null)
}

/** A slash list; `?` is unknown. */
function numbers(s: string): (number | null)[] {
  return s.split('/').map((n) => (n === '?' ? null : Number(n)))
}

/** The ranks a piece of a description speaks for. `label` is empty when it speaks for all of them. */
interface Scope {
  from: number
  to: number
  label: string
  text: string
}

const SCOPE_MARK = /''+\s*(Ranks?\s+(\d+)(?:\s*[–-]\s*(\d+))?)\s*''+/gi

/** The description cut at its `''Ranks 1–3''` headings; one scope over every rank when it has none. */
function scopesOf(raw: string, maxRank: number): Scope[] {
  const marks = [...raw.matchAll(SCOPE_MARK)]
  if (marks.length === 0) return [{ from: 1, to: maxRank, label: '', text: cleanText(raw) }]
  const scopes = marks.map((m, i): Scope => {
    const text = cleanText(raw.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : raw.length))
    return { from: Number(m[2]), to: Number(m[3] ?? m[2]), label: m[1].replace(/\s+/g, ' '), text }
  })
  const head = cleanText(raw.slice(0, marks[0].index))
  return head === '' ? scopes : [{ from: 1, to: maxRank, label: '', text: head }, ...scopes]
}

/** Levels for a scope: the whole list when it covers every rank, else only that scope's ranks. */
function setLevels(req: AaRequirements, lv: (number | null)[], scope: Scope, maxRank: number): boolean {
  if (scope.label === '') {
    if (req.levels.length > 0) return lv.join('/') === req.levels.join('/')
    req.levels = lv
    return true
  }
  const full = Array.from({ length: maxRank }, (_v, i) => (req.levels.length === 0 ? null : req.levels[Math.min(i, req.levels.length - 1)]))
  for (let r = scope.from; r <= Math.min(scope.to, maxRank); r++) full[r - 1] = lv[Math.min(r - scope.from, lv.length - 1)]
  req.levels = full
  return true
}

/** One comma-separated piece of a `Requirements:` clause. */
function readPiece(piece: string, req: AaRequirements, scope: Scope, maxRank: number): void {
  const level = /^level\s+((?:\d+|\?)(?:\/(?:\d+|\?))*)$/i.exec(piece)
  if (level) {
    if (!setLevels(req, numbers(level[1]), scope, maxRank)) req.unparsed.push(piece)
    return
  }
  const pre = /^(.+?)\s+(?:at\s+)?(?:level|rank)\s+(\d+(?:\/\d+)*)$/i.exec(piece)
  if (pre) {
    // a scope that starts above rank 1 asks nothing (0) of the ranks below it
    const below = Array.from({ length: scope.from - 1 }, () => 0)
    addPrereq(req, { name: pre[1].trim(), ranks: [...below, ...pre[2].split('/').map(Number)] })
    return
  }
  const spend = /^must spend (\d+) (?:ability|aa) points?/i.exec(piece)
  if (spend) {
    req.pointsSpent = Number(spend[1])
    return
  }
  req.unparsed.push(piece)
}

function addPrereq(req: AaRequirements, p: AaPrereq): void {
  if (!req.prereqs.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) req.prereqs.push(p)
}

/** Text after `Requirements:` up to the end of its sentence, and what follows it. */
function splitClause(after: string): { clause: string; rest: string } {
  const m = /^(.*?)(?:\.(?:\s|$)|$)/.exec(after)
  const clause = m ? m[1].trim() : after.trim()
  return { clause, rest: after.slice(m ? m[0].length : after.length).trim() }
}

/** Sentences in the prose that also gate ranks. */
function proseGates(text: string, req: AaRequirements, maxRank: number): void {
  for (const m of text.matchAll(/Requires ([A-Z][\w' ]+?) rank (\d+(?:\/\d+)*)/g)) {
    addPrereq(req, { name: m[1].trim(), ranks: m[2].split('/').map(Number) })
  }
  for (const m of text.matchAll(/Must spend (\d+) (?:ability|AA) points?/gi)) req.pointsSpent = Number(m[1])
  // `Rank 2 requires level 59`, `Rank 2 (level 53):`, `Rank 3: Level 50,`, `Rank 4 Granted at
  // level 55` — that rank and every one
  // above it need the stated level.
  for (const m of text.matchAll(/Rank (\d+)(?: requires level |: Level | \(level |:? Granted at level )(\d+)/gi)) {
    const from = Number(m[1])
    if (req.levels.length === 0 || from > maxRank) continue
    const base = Array.from({ length: maxRank }, (_v, i) => req.levels[Math.min(i, req.levels.length - 1)])
    for (let r = from; r <= maxRank; r++) base[r - 1] = Math.max(base[r - 1] ?? 0, Number(m[2]))
    req.levels = base
  }
}

/** The description split from its requirement clauses, the clauses parsed. */
export function parseRequirements(rawDescription: string, maxRank: number): { description: string; req: AaRequirements } {
  const req: AaRequirements = { levels: [], prereqs: [], pointsSpent: null, raw: null, unparsed: [] }
  const scopes = scopesOf(rawDescription, maxRank)
  const prose: string[] = []
  const clauses: string[] = []
  for (const scope of scopes) {
    const parts = scope.text.split(/Requirements:\s*/i)
    const own = [parts[0].trim()]
    for (const after of parts.slice(1)) {
      const { clause, rest } = splitClause(after)
      clauses.push(scope.label === '' ? clause : `${scope.label}: ${clause}`)
      for (const piece of clause.split(',').map((p) => p.trim()).filter((p) => p !== '')) readPiece(piece, req, scope, maxRank)
      own.push(rest)
    }
    // `''Rank 7'' Requires level 51 and increases …`
    const inline = scope.label === '' ? null : /^Requires level (\d+)\b/i.exec(scope.text)
    if (inline) setLevels(req, [Number(inline[1])], scope, maxRank)
    const text = own.filter((p) => p !== '').join(' ')
    if (text !== '') prose.push(scope.label === '' ? text : `${scope.label}: ${text}`)
  }
  const description = prose.join(' ')
  proseGates(description, req, maxRank)
  req.raw = clauses.length > 0 ? clauses.join('; ') : null
  return { description, req }
}

function isRemoved(nameCell: string, desc: string): boolean {
  return /<s>/i.test(nameCell) || /this aa has been removed/i.test(desc)
}

function renamed(wikiName: string): string {
  return WIKI_RENAMES[wikiName] ?? wikiName
}

function parseRanks(cell: string, issues: string[]): number {
  const text = cleanText(cell)
  if (/^\d+$/.test(text)) return Number(text)
  issues.push(`ranks not read: "${text}"`)
  return 1
}

/** A General / Archetype / Class row: Name | Ranks | Cost | Description. */
export function bought(cells: string[], block: AaSectionBlock): AaCatalogEntry | null {
  const wikiName = cleanText(cells[0] ?? '')
  if (wikiName === '') return null
  const name = renamed(wikiName)
  const issues: string[] = []
  if (cells.length !== 4) issues.push(`row has ${String(cells.length)} cells, expected 4`)
  const maxRank = parseRanks(cells[1] ?? '', issues)
  const costs = parseCosts(cells[2] ?? '', maxRank, issues)
  const rawDesc = cells.slice(3).join(' ')
  const { description, req } = parseRequirements(rawDesc, maxRank)
  if (req.unparsed.length > 0) issues.push(`requirement not read: ${req.unparsed.map((u) => `"${u}"`).join(', ')}`)
  const entry: AaCatalogEntry = { name, section: block.section, maxRank, costs, description, req }
  if (name !== wikiName) entry.wikiName = wikiName
  if (block.cls) entry.classes = [block.cls]
  if (isRemoved(cells[0] ?? '', rawDesc)) entry.removed = true
  if (issues.length > 0) entry.issues = issues
  return entry
}

function grantOf(name: string): AaGrant {
  return /^(class |race )?reincarnation:/i.test(name) ? 'reincarnation' : 'achievement'
}

/** The client's name for a Special row: race reincarnations are `Race Reincarnation:` in game. */
function clientName(wikiName: string): string {
  const m = /^Class Reincarnation: (.+)$/.exec(wikiName)
  if (!m || CLASS_ABBR[m[1].toLowerCase()] !== undefined) return renamed(wikiName)
  return `Race Reincarnation: ${m[1]}`
}

/** A Special row: Name | Rank I | Rank II | Rank III | Description | [activated ability]. */
export function special(cells: string[]): AaCatalogEntry | null {
  const wikiName = cleanText(cells[0] ?? '')
  if (wikiName === '') return null
  const issues: string[] = []
  const rankValues = cells.slice(1, 4).map(cleanText)
  if (cells.length < 5) issues.push(`row has ${String(cells.length)} cells, expected 5 or 6`)
  const garbled = rankValues.filter((v) => /&|rank\s*[ivx]+/i.test(v))
  if (garbled.length > 0) issues.push(`rank values not read: ${garbled.map((g) => `"${g}"`).join(', ')}`)
  const { description, req } = parseRequirements(cells[4] ?? '', rankValues.length)
  const name = clientName(wikiName)
  const entry: AaCatalogEntry = {
    name,
    section: 'special',
    maxRank: rankValues.length,
    costs: [],
    description,
    req,
    granted: grantOf(name),
    rankValues
  }
  if (name !== wikiName) entry.wikiName = wikiName
  const activated = cleanText(cells.slice(5).join(' '))
  if (activated !== '') entry.activated = activated
  if (issues.length > 0) entry.issues = issues
  return entry
}

/** Fold a class AA listed under a second class into the first listing. */
function mergeInto(prev: AaCatalogEntry, next: AaCatalogEntry): void {
  prev.classes = [...new Set([...(prev.classes ?? []), ...(next.classes ?? [])])].sort()
  if (next.description !== prev.description || next.costs.join('/') !== prev.costs.join('/')) {
    const where = (next.classes ?? []).join(',')
    prev.issues = [...(prev.issues ?? []), `also listed under ${where}, which says: "${next.description}" (cost ${next.costs.join('/')})`]
  }
}

/** `Requirements: Level 52, Permanent Illusion.` names an AA with no rank: rank 1 of it is needed. */
function nameOnlyPrereqs(entries: AaCatalogEntry[]): void {
  const names = new Map(entries.map((e) => [e.name.toLowerCase(), e.name]))
  for (const e of entries) {
    const found = e.req.unparsed.filter((u) => names.has(u.toLowerCase()))
    if (found.length === 0) continue
    for (const u of found) addPrereq(e.req, { name: names.get(u.toLowerCase()) ?? u, ranks: [1] })
    e.req.unparsed = e.req.unparsed.filter((u) => !found.includes(u))
    if (e.req.unparsed.length === 0) e.issues = e.issues?.filter((i) => !i.startsWith('requirement not read'))
    if (e.issues?.length === 0) delete e.issues
  }
}

/** Every AA on the page, in page order; a class AA two classes list is one entry. */
export function parseAaCatalog(wt: string): AaCatalogEntry[] {
  const out: AaCatalogEntry[] = []
  const byKey = new Map<string, AaCatalogEntry>()
  for (const block of aaSections(wt)) {
    for (const cells of tableRowCells(block.body)) {
      const entry = block.section === 'special' ? special(cells) : bought(cells, block)
      if (!entry) continue
      const key = `${entry.section}|${entry.name.toLowerCase()}`
      const prev = byKey.get(key)
      if (prev && entry.section === 'class') mergeInto(prev, entry)
      else if (prev) prev.issues = [...(prev.issues ?? []), 'listed twice in its section; the first listing is kept']
      else {
        byKey.set(key, entry)
        out.push(entry)
      }
    }
  }
  nameOnlyPrereqs(out)
  return out
}

/**
 * A streaming reader for the ProjectEQ (PEQ) MariaDB dump, `peq-dump/create_tables_content.sql`.
 *
 * The dump is UNTRUSTED DATA. Nothing here executes it, hands it to a database or evaluates any
 * part of it: each wanted table's `CREATE TABLE` block is read for its column NAMES, and each of
 * its `INSERT INTO ... VALUES` rows is tokenized by hand into strings, numbers and NULLs. Every
 * other line is skipped.
 *
 * The dump's own layout (mysqldump, measured on the 2026-11-28 snapshot): one `INSERT INTO
 * \`t\` VALUES` line, then one `(...)` tuple per line ending in `,` or `;`. A table may have
 * several INSERT statements. Column order comes from the CREATE TABLE block, so a schema that
 * gains a column does not shift every later field.
 */
import { createReadStream } from 'fs'
import { createInterface } from 'readline'

export type SqlValue = string | number | null
export type SqlRow = Record<string, SqlValue>

const CREATE_RE = /^CREATE TABLE `([a-z_]+)` \($/
const COLUMN_RE = /^ {2}`([a-z_0-9]+)` /
const INSERT_RE = /^INSERT INTO `([a-z_]+)` VALUES/

/** Read one quoted SQL string starting at `s[i] === "'"`. Returns the text and the index after it. */
function readString(s: string, start: number): [string, number] {
  let out = ''
  let i = start + 1
  while (i < s.length) {
    const c = s[i]
    if (c === '\\') {
      const n = s[i + 1] ?? ''
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n === '0' ? '' : n
      i += 2
    } else if (c === "'") {
      if (s[i + 1] === "'") {
        out += "'"
        i += 2
      } else return [out, i + 1]
    } else {
      out += c
      i += 1
    }
  }
  return [out, i]
}

/** A bare token (number or NULL) as a value. */
function bareValue(token: string): SqlValue {
  const t = token.trim()
  if (t === 'NULL' || t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : t
}

/** Tokenize one `(a,'b',NULL,...)` tuple line into its values. */
export function parseTuple(line: string): SqlValue[] {
  const s = line.trim().replace(/[,;]$/, '')
  if (!s.startsWith('(') || !s.endsWith(')')) return []
  const body = s.slice(1, -1)
  const out: SqlValue[] = []
  let i = 0
  let bare = ''
  while (i < body.length) {
    const c = body[i]
    if (c === "'") {
      const [text, next] = readString(body, i)
      out.push(text)
      i = next
      bare = ''
      // skip to the comma after the string
      while (i < body.length && body[i] !== ',') i += 1
      i += 1
      continue
    }
    if (c === ',') {
      out.push(bareValue(bare))
      bare = ''
    } else bare += c
    i += 1
  }
  if (bare !== '' || body.endsWith(',')) out.push(bareValue(bare))
  return out
}

interface ReaderState {
  inCreate: string | null
  inInsert: string | null
  columns: Map<string, string[]>
}

function onCreateLine(state: ReaderState, line: string): void {
  const table = state.inCreate
  if (table === null) return
  const col = COLUMN_RE.exec(line)
  if (col?.[1] !== undefined) state.columns.get(table)?.push(col[1])
  else if (line.startsWith(')')) state.inCreate = null
}

function onInsertLine(state: ReaderState, line: string, out: Map<string, SqlRow[]>): void {
  const table = state.inInsert
  if (table === null) return
  const cols = state.columns.get(table) ?? []
  const values = parseTuple(line)
  if (values.length === cols.length) {
    const row: SqlRow = {}
    cols.forEach((c, k) => (row[c] = values[k] ?? null))
    out.get(table)?.push(row)
  }
  if (line.trimEnd().endsWith(';')) state.inInsert = null
}

/** Stream the dump once and return the rows of each wanted table, keyed by column name. */
export async function readTables(path: string, wanted: readonly string[]): Promise<Map<string, SqlRow[]>> {
  const want = new Set(wanted)
  const out = new Map<string, SqlRow[]>(wanted.map((t) => [t, []]))
  const state: ReaderState = { inCreate: null, inInsert: null, columns: new Map() }
  const rl = createInterface({ input: createReadStream(path, { encoding: 'latin1' }), crlfDelay: Infinity })
  for await (const line of rl) {
    if (state.inCreate !== null) {
      onCreateLine(state, line)
      continue
    }
    if (state.inInsert !== null) {
      onInsertLine(state, line, out)
      continue
    }
    const create = CREATE_RE.exec(line)
    if (create?.[1] !== undefined && want.has(create[1])) {
      state.inCreate = create[1]
      state.columns.set(create[1], [])
      continue
    }
    const insert = INSERT_RE.exec(line)
    if (insert?.[1] !== undefined && want.has(insert[1])) state.inInsert = insert[1]
  }
  return out
}

/** A row field as a number, or `fallback`. */
export function num(row: SqlRow, key: string, fallback = 0): number {
  const v = row[key]
  return typeof v === 'number' ? v : fallback
}

/** A row field as a string, or ''. */
export function str(row: SqlRow, key: string): string {
  const v = row[key]
  return typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v)
}

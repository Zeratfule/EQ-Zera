/**
 * engine-answers-diff.mts — THE IDENTITY PROOF for an engine memory or speed change (perf plan
 * 2026-12-03). Compares two `parity <log> --answers [--lane]` outputs line by line:
 *
 *   npx tsx scripts/engine-answers-diff.mts <before.ndjson> <after.ndjson>
 *
 * Every answer a surface can read (each module's snapshot, the combat snapshot, the fight list,
 * every fight's scope and timeline) must be BYTE-identical. The checkpoint parts are compared as
 * CANONICAL JSON instead: a checkpoint serializes `HashMap`s and `HashSet`s, whose order is the
 * process's random hash seed, so two runs of the SAME build already differ there byte for byte.
 * Canonical means object keys sorted and every array's elements sorted by their canonical text;
 * the order a `Vec` carries is still held to identity through the answers it produces.
 *
 * Exit 0 when identical, 1 with the first differing tags otherwise. Prints no log content: the
 * inputs are derived from the owner's log and stay on his machine.
 */
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }

function canon(v: Json): string {
  if (Array.isArray(v)) return `[${v.map(canon).sort().join(',')}]`
  if (v !== null && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(v[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v)
}

/** A checkpoint part is a JSON string holding the part's own JSON text. */
function canonPart(body: string): string {
  const outer = JSON.parse(body) as Json
  if (typeof outer !== 'string') return canon(outer)
  try {
    return canon(JSON.parse(outer) as Json)
  } catch {
    return outer
  }
}

async function lines(path: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const rl = createInterface({ input: createReadStream(path), crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line) continue
    const tab = line.indexOf('\t')
    const tag = line.slice(0, tab)
    if (out.has(tag)) throw new Error(`${path}: the tag ${tag} appears twice`)
    out.set(tag, line.slice(tab + 1))
  }
  return out
}

const [beforePath, afterPath] = process.argv.slice(2)
if (!beforePath || !afterPath) {
  console.error('usage: engine-answers-diff.mts <before.ndjson> <after.ndjson>')
  process.exit(2)
}
const [before, after] = await Promise.all([lines(beforePath), lines(afterPath)])
const differing: string[] = []
const counts = { answers: 0, checkpoint: 0, bytes: 0 }
for (const tag of new Set([...before.keys(), ...after.keys()])) {
  const a = before.get(tag)
  const b = after.get(tag)
  if (a === undefined || b === undefined) {
    differing.push(`${tag} (${a === undefined ? 'only after' : 'only before'})`)
    continue
  }
  counts.bytes += a.length
  if (tag.startsWith('checkpoint:')) {
    counts.checkpoint++
    if (a !== b && canonPart(a) !== canonPart(b)) differing.push(tag)
  } else {
    counts.answers++
    if (a !== b) differing.push(tag)
  }
}
const mb = (counts.bytes / 1048576).toFixed(1)
if (differing.length === 0) {
  console.log(
    `IDENTICAL: ${counts.answers} answers byte-identical, ${counts.checkpoint} checkpoint parts equal as canonical JSON (${mb} MB compared)`
  )
  process.exit(0)
}
console.log(`DIFFERENT: ${differing.length} of ${before.size} lines differ; first: ${differing.slice(0, 12).join(', ')}`)
process.exit(1)

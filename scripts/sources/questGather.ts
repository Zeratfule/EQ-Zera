// questGather.ts - THE "Items You Can Get Any Time" TABLE, as steps.
//
// The class epics were rewritten in December 2026: the checklist now starts at the first hand-in and
// says "these steps assume you already have the items from" this table, `! Item !! NPC !! Zone !!
// Stage`, 16 pages. Read without it, the Magician epic went from 46 steps to 18 and never said where
// the torn pages drop. The source cell is free text as often as an NPC ("Foraged", "Common
// creatures", "Made by a smith"), so a row is stated as the page states it and never worded as a kill.

const SECTION = /^(=+)\s*Items You Can Get Any Time\s*\1\s*$([\s\S]*?)(?=^=+[^=].*=+\s*$|(?![\s\S]))/im
const HEADER = /^!\s*Item\s*!!\s*NPC\s*!!\s*Zone\s*!!\s*Stage\s*$/im

/** The table's rows, under the page's own heading; nothing when the page has no such table. */
export function gatherLines(wikitext: string, plain: (wikitext: string) => string): { text: string; raw: string }[] {
  const section = SECTION.exec(wikitext)?.[2] ?? ''
  if (!HEADER.test(section)) return []
  const rows = section.split(/^\|-.*$/m).flatMap((row) => {
    const cells = row
      .split(/^\|(?![-}])|\|\|/m)
      .slice(1)
      .map((c) => c.split(/^\|\}/m)[0].trim())
    if (cells.length !== 4) return []
    const [item, source, zone, stage] = cells.map((c) => plain(c).replace(/\s+/g, ' ').trim())
    const where = [source, zone].filter((t) => t !== '' && t !== '-').join(', ')
    if (!item) return []
    return [{ text: `${item}${where ? `: ${where}` : ''}${stage ? ` (stage ${stage})` : ''}`, raw: cells.slice(0, 3).join(' ') }]
  })
  if (rows.length === 0) return []
  const heading = 'Items you can get any time:'
  return [{ text: heading, raw: heading }, ...rows]
}

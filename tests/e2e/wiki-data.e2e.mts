/**
 * THE WIKI'S DAILY DATA FILE (src/main/wikiData.ts), over a real HTTP round trip to a server this
 * spec runs: the manifest, the gzip, the checksum, the worker, and the answers the app gives.
 *
 *   • a name the app ships is answered without asking anybody;
 *   • an unknown mob and item are answered from one download, however many are asked;
 *   • a raid target gets the wiki's page over the shipped one;
 *   • a name the wiki does not have is "not found", not "offline";
 *   • a file that fails its checksum is refused, and then the answer is "offline".
 *
 * Run: `npm run test:e2e -- wiki-data`.
 */
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import type { Page } from 'playwright-core'
import { buildIfStale, check, note, reportRun, waitHydrated } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture } from './logFixture.mjs'

const MOB = 'Zz Test Captain'
const ITEM = 'Zz Test Warbow'
const PACK = gzipSync(
  JSON.stringify({
    items: [{ name: ITEM, wikiTitle: ITEM, displayLines: ['No Trade', 'Slot: RANGE'], dropSources: [{ name: MOB, zone: 'Najena' }] }],
    npcs: [
      { name: MOB, wikiTitle: MOB, levelMin: 58, levelMax: 58, zone: 'Najena' },
      { name: 'Venril Sathir', wikiTitle: 'Venril Sathir', levelMin: 65, levelMax: 65, zone: "Veeshan's Peak", raidInstance: true }
    ]
  })
)

interface Known {
  zone?: string
  levelText?: string
  offline?: boolean
  notFound?: boolean
  dropsWiki?: { item: string }[]
  dropsFrom?: { mob: string }[]
}

const ask = (page: Page, kind: 'lookupMob' | 'lookupItem', name: string): Promise<Known> =>
  page.evaluate(
    ([k, n]) => (window as unknown as { eq: Record<string, (x: string) => Promise<unknown>> }).eq[k](n) as Promise<Known>,
    [kind, name] as const
  )

/** Serve the file, and launch the app against it. */
async function withApp(sha256: string, body: (page: Page, hits: string[]) => Promise<void>): Promise<void> {
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url ?? '')
    if (req.url === '/manifest.json') {
      res.end(JSON.stringify({ version: 'test-1', pack: 'pack.json.gz', sha256, bytes: PACK.length }))
    } else res.end(PACK)
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`
  const { app, close } = await launchOnFixture('e2e-toast.log', { env: { EQ_WIKI_DATA_URL: url } })
  try {
    const page = await mainWindow(app)
    await page.waitForSelector('[data-testid="nav-preferences"]', { timeout: 60_000 })
    await waitHydrated(page)
    await body(page, hits)
  } finally {
    await close()
    server.close()
  }
}

async function run(): Promise<void> {
  buildIfStale()
  await withApp(createHash('sha256').update(PACK).digest('hex'), async (page, hits) => {
    const shipped = await ask(page, 'lookupMob', 'a froglok gaz squire')
    check('a mob the app ships is answered', shipped.offline !== true && shipped.notFound !== true)
    check('…without asking anybody', hits.length === 0, hits.join(' '))

    const mob = await ask(page, 'lookupMob', MOB)
    check('an unknown mob is answered from the file', mob.zone === 'Najena' && mob.levelText === '58', JSON.stringify(mob))
    check('…with its drops', mob.dropsWiki?.[0]?.item === ITEM)
    const item = await ask(page, 'lookupItem', ITEM)
    check('so is an unknown item', item.dropsFrom?.[0]?.mob === MOB, JSON.stringify(item))
    const vs = await ask(page, 'lookupMob', 'Venril Sathir')
    check("a raid target gets the wiki's page over the shipped one", vs.zone === "Veeshan's Peak" && vs.levelText === '65', JSON.stringify(vs))
    const none = await ask(page, 'lookupMob', 'Zz Nobody At All')
    check('a name the wiki lacks is not found, not offline', none.notFound === true && none.offline !== true)
    check('all of it cost one download', hits.join(' ') === '/manifest.json /pack.json.gz', hits.join(' '))
  })
  await withApp('0'.repeat(64), async (page) => {
    const mob = await ask(page, 'lookupMob', MOB)
    check('a file that fails its checksum is refused', mob.offline === true && mob.zone === undefined, JSON.stringify(mob))
  })
  reportRun()
}

run().catch((err: unknown) => {
  console.error('e2e: harness error -', err)
  note('the wiki-data spec did not complete')
  process.exitCode = 1
})

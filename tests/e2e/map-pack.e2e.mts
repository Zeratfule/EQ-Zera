/**
 * Headless Electron integration test for the BREWALL MAP PACK card (Preferences -> Game,
 * shared/mapPack.ts).
 *
 * NO REAL NETWORK, NO REAL GAME FOLDER. eqmaps.info is a loopback stub this spec serves
 * (`EQ_E2E_MAP_PACK_ORIGIN`, the one variable src/main/mapPack/source.ts reads, and only under
 * EQ_E2E): a WordPress-shaped media index and a hand-written zip of synthetic map files. The EQ
 * install is a STAGED TEMP FOLDER (logFixture's `EQ_INSTALL_DIR`) with a synthetic `maps` folder,
 * never the `{ maps: true }` junction to the real install, so every write lands in the temp folder.
 *
 * CLAIMS:
 *   1. The card shows the shared risk notice verbatim, says Not installed, credits Brewall with a
 *      link to his page, and says the in-game step. Looking contacts nobody and writes nothing.
 *   2. Check for updates asks the stub and states the newest release.
 *   3. The first Install waits behind the in-page notice (nothing downloaded or written); accepting
 *      downloads, installs into maps\Brewall exactly the zip's files, leaves the game's own map
 *      byte-identical, and says the last step prominently.
 *   4. Remove asks first, then takes the folder away; the game's map is untouched.
 *
 * Run: `node --import tsx tests/e2e/run-all.mts map-pack`
 */
import { createServer, type Server } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { ARTIFACTS, buildIfStale, check, countOf, dumpArtifacts, failures, reportRun, settle, settleGone } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture, stageFixture } from './logFixture.mjs'
import { openPrefs, openSection } from './prefsFirstPaintSteps.mjs'
import { buildZip, packFiles } from '../mapPackZip.mjs'
import { MAP_PACK_DISCLAIMER } from '../../src/shared/gameModsDisclaimer'
import { BREWALL_PAGE_URL, MAP_PACK_HOW_TO } from '../../src/shared/mapPack'

const CARD = '[data-testid="pref-map-pack"]'
const GAME_MAP = 'L 1.0000, 2.0000, 3.0000,  4.0000, 5.0000, 6.0000,  0, 0, 0\r\n'
const FILES = packFiles('e2e')
const ZIP = buildZip(FILES)
const ZIP_PATH = '/wp-content/uploads/2024/01/brewall-20240109.zip'

interface Stub {
  origin: string
  requests: string[]
  close: () => Promise<void>
}

async function startStub(): Promise<Stub> {
  const requests: string[] = []
  let origin = ''
  const server: Server = createServer((req, res) => {
    const path = req.url ?? '/'
    requests.push(path)
    if (path.startsWith('/wp-json/wp/v2/media?')) {
      const index = [
        { source_url: `${origin}/wp-content/uploads/2024/11/ToB-20241126.zip`, filesize: 512 },
        { source_url: `${origin}${ZIP_PATH}`, filesize: ZIP.length },
        { source_url: `${origin}/wp-content/uploads/2023/06/brewall-20230623.zip`, filesize: 1 }
      ]
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(index))
      return
    }
    if (path === ZIP_PATH) {
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': String(ZIP.length) })
      res.end(ZIP)
      return
    }
    res.writeHead(404)
    res.end('not found')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const addr = server.address()
  origin = `http://127.0.0.1:${String(typeof addr === 'object' && addr ? addr.port : 0)}`
  return { origin, requests, close: () => new Promise<void>((r) => server.close(() => r())) }
}

const textOf = (page: Page, testid: string): Promise<string> =>
  page.$eval(`[data-testid="${testid}"]`, (el) => el.textContent ?? '').catch(() => '')

async function dismissFirstRunNotice(page: Page): Promise<void> {
  const notice = '[data-testid="telemetry-notice"]'
  await page.waitForSelector(notice, { timeout: 30_000 }).catch(() => undefined)
  if ((await countOf(page, notice)) === 0) return
  await page.click('[data-testid="telemetry-notice-off"]')
  await settleGone(page, notice, { timeoutMs: 8_000 })
}

const until = (page: Page, testid: string, ok: (t: string) => boolean): Promise<string> =>
  settle(() => textOf(page, testid), ok, { timeoutMs: 60_000 })

async function stepOpen(page: Page, maps: string, stub: Stub): Promise<void> {
  await openPrefs(page)
  await openSection(page, 'game', CARD)
  check('the card shows the shared risk notice verbatim', (await textOf(page, 'map-pack-disclaimer')).trim() === MAP_PACK_DISCLAIMER)
  const state = await until(page, 'map-pack-state', (t) => t.startsWith('Not installed.'))
  check('a fresh install says Not installed', state.startsWith('Not installed.'), state)
  check('the latest is not checked until asked', (await textOf(page, 'map-pack-latest')).includes('not checked yet'))
  check('the in-game step is on the card', (await textOf(page, 'map-pack-howto')) === MAP_PACK_HOW_TO)
  const href = await page.$eval('[data-testid="map-pack-credit"] a', (a) => a.getAttribute('href')).catch(() => '')
  check('Brewall is credited with a link to his page', href === BREWALL_PAGE_URL && (await textOf(page, 'map-pack-credit')).includes('Maps by Brewall'), String(href))
  check('looking contacts nobody and writes nothing', stub.requests.length === 0 && !existsSync(join(maps, 'Brewall')))
}

async function stepCheck(page: Page): Promise<void> {
  await page.click('[data-testid="map-pack-check"]')
  const latest = await until(page, 'map-pack-latest', (t) => t.includes('2024-01-09'))
  check('Check for updates names the newest full set (not the add-on, not the older set)', latest.includes('Brewall 2024-01-09'), latest)
}

async function stepInstall(page: Page, app: ElectronApplication, maps: string, stub: Stub): Promise<void> {
  await page.click('[data-testid="map-pack-install"]')
  await page.waitForSelector('[data-testid="map-pack-accept"]', { timeout: 10_000 })
  check('the first Install asks first, with the notice', (await textOf(page, 'map-pack-accept')).includes(MAP_PACK_DISCLAIMER))
  check('nothing is downloaded or written before the answer', !stub.requests.includes(ZIP_PATH) && !existsSync(join(maps, 'Brewall')))
  await page.click('[data-testid="map-pack-accept-yes"]')
  const state = await until(page, 'map-pack-state', (t) => t.startsWith('Installed:'))
  check('accepting installs and the card says which release', state.startsWith(`Installed: Brewall 2024-01-09 (${String(FILES.length)} map files)`), state)
  const pack = join(maps, 'Brewall')
  const names = existsSync(pack) ? readdirSync(pack) : []
  check('maps\\Brewall holds exactly the pack\'s files', names.length === FILES.length, String(names.length))
  check('with the pack\'s bytes', FILES.every((f) => existsSync(join(pack, f.name)) && readFileSync(join(pack, f.name)).equals(f.body)))
  check('the game\'s own map is byte-identical', readFileSync(join(maps, 'freporte.txt'), 'latin1') === GAME_MAP)
  const next = await textOf(page, 'map-pack-next-step')
  check('the last step is said right after the install', next === `Last step: ${MAP_PACK_HOW_TO}`, next)
  await shoot(page, app, 'map-pack-card.png')
}

/**
 * A picture for the report, not a claim. Playwright's shots wait for a frame a never-mapped window
 * does not produce, so this asks main's `webContents.capturePage` (the combat-share precedent);
 * a failure is a note, not a red. MEASURED: the never-mapped window may hand back its last
 * composited frame (here, the accept confirm), so the picture can trail the state by a step.
 */
async function shoot(page: Page, app: ElectronApplication, name: string): Promise<void> {
  await page.$eval(CARD, (el) => el.scrollIntoView({ block: 'end' }))
  try {
    const b64 = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /index\.html/.test(w.webContents.getURL()))
      if (!win) return ''
      win.webContents.invalidate()
      return (await win.webContents.capturePage()).toPNG().toString('base64')
    })
    if (b64 === '') return
    mkdirSync(ARTIFACTS, { recursive: true })
    writeFileSync(join(ARTIFACTS, name), Buffer.from(b64, 'base64'))
    console.log(`artifact: ${join(ARTIFACTS, name)}`)
  } catch (e) {
    console.log('screenshot skipped:', String(e))
  }
}

async function stepRemove(page: Page, maps: string): Promise<void> {
  await page.click('[data-testid="map-pack-remove"]')
  await page.waitForSelector('[data-testid="map-pack-remove-confirm"]', { timeout: 10_000 })
  check('Remove asks first', existsSync(join(maps, 'Brewall')))
  await page.click('[data-testid="map-pack-remove-confirm-yes"]')
  const state = await until(page, 'map-pack-state', (t) => t.startsWith('Not installed.'))
  check('Remove takes the folder away', state.startsWith('Not installed.') && !existsSync(join(maps, 'Brewall')), state)
  check('and the game\'s own map is untouched', readFileSync(join(maps, 'freporte.txt'), 'latin1') === GAME_MAP)
}

async function main(): Promise<void> {
  buildIfStale()
  const stub = await startStub()
  const log = stageFixture('e2e-telemetry.log')
  const maps = join(log.installDir, 'maps')
  mkdirSync(maps, { recursive: true })
  writeFileSync(join(maps, 'freporte.txt'), GAME_MAP, 'latin1')
  const app = await launchOnFixture(log, { waitForEngine: false, env: { EQ_E2E_MAP_PACK_ORIGIN: stub.origin } })
  const consoleErrors: string[] = []
  try {
    const page = await mainWindow(app.app)
    page.on('pageerror', (e) => consoleErrors.push(String(e)))
    await dismissFirstRunNotice(page)
    await stepOpen(page, maps, stub)
    await stepCheck(page)
    await stepInstall(page, app.app, maps, stub)
    await stepRemove(page, maps)
    if (failures.length) await dumpArtifacts(page, 'map-pack-FAIL')
  } finally {
    await app.close()
    await log.dispose()
    await stub.close()
  }
  check('no renderer page errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  reportRun()
}

main().catch((err: unknown) => {
  console.error('e2e: harness error -', err)
  process.exitCode = 1
})

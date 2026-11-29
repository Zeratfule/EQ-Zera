// MapPackSetting — Preferences -> Game -> "Map pack (Brewall)" (shared/mapPack.ts).
//
// One click downloads the newest Brewall map set from his own site and installs it into
// `<EQ folder>\maps\Brewall`, the named map set the game's map window lists. Main does every
// network and file operation and decides every path; this card shows versions and asks.
//
// OFF BY DEFAULT, AND THE NOTICE IS THE OWNER'S RULING for anything that writes game files: nothing
// is written until the player presses Install and accepts the use-at-your-own-risk notice (in page,
// once, remembered in main's store, and main refuses an install without it). The notice is always
// on the card. The one step the app cannot take (the game keeps no setting for the chosen map set)
// is said on the card and again, prominently, right after an install.
//
// ONE BORDER: PreferencesView wraps each item in an outlined Paper, so this renders bare Stacks.

import { type JSX, useState } from 'react'
import { Alert, Button, LinearProgress, Link, Stack, Typography } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import { BREWALL_CREDIT, BREWALL_PAGE_URL, MAP_PACK_HOW_TO, type MapPackProgress, type MapPackView } from '@shared/mapPack'
import { MAP_PACK_DISCLAIMER } from '@shared/gameModsDisclaimer'
import { useMapPack, type MapPackActions } from './useMapPack'

const WHAT_IT_DOES =
  "Downloads Brewall's EverQuest map pack (about 1,700 zone maps with named mobs, quest NPCs, zone lines and ground spawns labelled) from his site and installs it as its own map set in your game's maps folder. " +
  "The game's own maps are never changed. You can update it or take it out again here."

const STATE_TEXT: Record<MapPackView['state'], string> = {
  'no-game': 'No maps folder was found in your EverQuest folder. Check the folder above.',
  'not-installed': 'Not installed.',
  installed: 'Installed.',
  'folder-taken':
    'Your maps folder already has a Brewall folder that EQ Zera did not put there (probably a copy installed by hand). EQ Zera does not change files it did not write: rename or delete that folder to install here.',
  'manifest-problem': "Nothing will be changed: EQ Zera's record of the files it wrote could not be used.",
  interrupted: 'An install or update did not finish. Close EverQuest and EQ Zera finishes or undoes it the next time it looks here.'
}

const PHASE_TEXT: Record<MapPackProgress['phase'], string> = {
  checking: 'Checking eqmaps.info...',
  downloading: 'Downloading...',
  verifying: 'Checking the download...',
  installing: 'Installing...',
  removing: 'Removing...'
}

const mb = (bytes: number): string => (bytes < 1024 * 1024 ? `${String(Math.ceil(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`)
const n = (x: number): string => x.toLocaleString('en-US')

function InstalledLine({ v }: { v: MapPackView }): JSX.Element {
  const i = v.installed
  if (!i) {
    return (
      <Typography variant="body2" data-testid="map-pack-state">
        {STATE_TEXT[v.state]}
        {v.problem === undefined ? '' : ` ${v.problem}`}
      </Typography>
    )
  }
  const when = i.installedAt ? ` on ${new Date(i.installedAt).toLocaleDateString()}` : ''
  const drift = i.missing + i.changed > 0 ? ` ${n(i.missing)} missing, ${n(i.changed)} changed since.` : ''
  return (
    <Typography variant="body2" data-testid="map-pack-state">
      {`Installed: Brewall ${i.date} (${n(i.files)} map files), installed${when}.${drift}`}
    </Typography>
  )
}

function LatestLine({ v }: { v: MapPackView }): JSX.Element {
  let text = 'Latest on eqmaps.info: not checked yet.'
  if (v.latest) {
    const size = v.latest.size === null ? '' : `, ${mb(v.latest.size)}`
    const tail = v.updateAvailable ? ' An update is available.' : v.installed ? ' You have the latest.' : ''
    text = `Latest on eqmaps.info: Brewall ${v.latest.date}${size}.${tail}`
  }
  return (
    <Typography variant="body2" data-testid="map-pack-latest" color={v.updateAvailable ? 'warning.main' : 'text.secondary'}>
      {text}
      {v.checkError ? ` Last check failed: ${v.checkError}` : ''}
    </Typography>
  )
}

function ProgressBar({ p }: { p: MapPackProgress | null }): JSX.Element | null {
  if (!p) return null
  const pct = p.total > 0 ? Math.min(100, (100 * p.done) / p.total) : 0
  const detail = p.phase === 'downloading' && p.total > 0 ? ` ${mb(p.done)} of ${mb(p.total)}` : ''
  return (
    <Stack spacing={0.5} data-testid="map-pack-progress">
      <LinearProgress variant={p.total > 0 ? 'determinate' : 'indeterminate'} value={pct} />
      <Typography variant="caption" color="text.secondary">{`${PHASE_TEXT[p.phase]}${detail}`}</Typography>
    </Stack>
  )
}

function ConfirmBox(props: { text: string; yes: string; onYes: () => void; onNo: () => void; testid: string }): JSX.Element {
  return (
    <Alert
      severity="warning"
      data-testid={props.testid}
      action={
        <Stack direction="row" spacing={1}>
          <Button size="small" color="inherit" onClick={props.onNo}>
            Cancel
          </Button>
          <Button size="small" variant="contained" color="warning" onClick={props.onYes} data-testid={`${props.testid}-yes`}>
            {props.yes}
          </Button>
        </Stack>
      }
    >
      {props.text}
    </Alert>
  )
}

type Confirming = 'none' | 'accept' | 'remove'

/** What the main button does now, or null when there is nothing to install. */
function primaryLabel(v: MapPackView): string | null {
  if (v.state === 'not-installed') return 'Install'
  if (v.state !== 'installed' || !v.installed) return null
  if (v.updateAvailable) return 'Update'
  return v.installed.missing > 0 ? 'Repair' : null
}

function PackButtons({ s, confirm }: { s: MapPackActions; confirm: (c: Confirming) => void }): JSX.Element | null {
  const v = s.view
  if (!v || v.state === 'no-game' || v.state === 'interrupted') return null
  if (v.state === 'manifest-problem') {
    return (
      <Stack direction="row">
        <Button size="small" disabled={s.working || v.busy} data-testid="map-pack-forget" onClick={s.forget}>
          Forget the old install
        </Button>
      </Stack>
    )
  }
  const blocked = s.working || v.busy || v.eqRunning
  const primary = primaryLabel(v)
  return (
    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
      {primary !== null && (
        <Button size="small" variant="contained" disabled={blocked} data-testid="map-pack-install" onClick={() => (v.accepted ? s.install() : confirm('accept'))}>
          {primary}
        </Button>
      )}
      <Button size="small" disabled={s.working || v.busy} data-testid="map-pack-check" onClick={s.check}>
        Check for updates
      </Button>
      {v.state === 'installed' && (
        <Button size="small" color="error" disabled={blocked} data-testid="map-pack-remove" onClick={() => confirm('remove')}>
          Remove
        </Button>
      )}
    </Stack>
  )
}

function PackControls({ s }: { s: MapPackActions }): JSX.Element {
  const [confirming, setConfirming] = useState<Confirming>('none')
  const answer = (then: () => void) => (): void => {
    setConfirming('none')
    then()
  }
  const no = (): void => setConfirming('none')
  if (confirming === 'accept') {
    return <ConfirmBox testid="map-pack-accept" text={MAP_PACK_DISCLAIMER} yes="I accept, install" onNo={no} onYes={answer(s.accept)} />
  }
  if (confirming === 'remove') {
    return (
      <ConfirmBox
        testid="map-pack-remove-confirm"
        text="Remove the Brewall map pack? Only the files EQ Zera wrote are taken out; files you changed stay, and the game's own maps are not touched."
        yes="Remove"
        onNo={no}
        onYes={answer(s.remove)}
      />
    )
  }
  return <PackButtons s={s} confirm={setConfirming} />
}

function Outcome({ s }: { s: MapPackActions }): JSX.Element | null {
  const m = s.message
  if (!m) return null
  return (
    <Alert severity={m.ok ? 'success' : 'error'} data-testid="map-pack-message">
      {m.text}
      {m.installed && (
        <Typography variant="body2" sx={{ mt: 0.5, fontWeight: 600 }} data-testid="map-pack-next-step">
          {`Last step: ${MAP_PACK_HOW_TO}`}
        </Typography>
      )}
    </Alert>
  )
}

export function MapPackSetting(): JSX.Element {
  const s = useMapPack()
  const v = s.view
  return (
    <Stack spacing={1.25} data-testid="pref-map-pack">
      <Typography variant="body2">{WHAT_IT_DOES}</Typography>
      <Alert severity="warning" data-testid="map-pack-disclaimer">
        {MAP_PACK_DISCLAIMER}
      </Alert>
      {v ? <InstalledLine v={v} /> : <Typography variant="body2">Checking your maps folder...</Typography>}
      {v && <LatestLine v={v} />}
      {v?.eqRunning && (
        <Typography variant="caption" color="warning.main" data-testid="map-pack-running">
          EverQuest is running (or EQ Zera could not tell). Close the game to install, update or remove.
        </Typography>
      )}
      <ProgressBar p={s.working ? s.progress : null} />
      <PackControls s={s} />
      <Outcome s={s} />
      <Typography variant="body2" data-testid="map-pack-howto">
        {MAP_PACK_HOW_TO}
      </Typography>
      <Typography variant="caption" color="text.secondary" data-testid="map-pack-credit">
        <Link href={BREWALL_PAGE_URL} target="_blank" rel="noreferrer">
          {BREWALL_CREDIT} <OpenInNewIcon sx={{ fontSize: 12, verticalAlign: 'text-bottom' }} />
        </Link>
        {'. Downloaded from his site when you press Install; EQ Zera does not host or change his maps.'}
      </Typography>
    </Stack>
  )
}

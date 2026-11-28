// MapPackSetting — Preferences -> Game -> "In-game map labels" (shared/mapPack.ts).
//
// Writes one label layer per zone (`<zone>_3.txt`) into the game's maps folder so the named mobs,
// quest NPCs and quest ground spawns the app knows about show in the GAME's own map window. Main
// does every file operation and decides every path; this card shows counts and asks.
//
// OFF BY DEFAULT, AND THE NOTICE IS THE OWNER'S RULING: nothing is written until the player presses
// Install and accepts the use-at-your-own-risk notice (in page, once, remembered in main's store,
// and main refuses an install without it). The notice is always on the card.
//
// ONE BORDER: PreferencesView wraps each item in an outlined Paper, so this renders bare Stacks.

import { type JSX, useCallback, useEffect, useState } from 'react'
import { Alert, Button, Stack, Typography } from '@mui/material'
import type { MapPackResult, MapPackState, MapPackView } from '@shared/mapPack'
import { MAP_PACK_DISCLAIMER } from '@shared/gameModsDisclaimer'

const WHAT_IT_DOES =
  'Adds EQ Zera labels to the map window inside EverQuest: named mobs (where the wiki says they stand), quest givers and quest NPCs, and quest ground spawns. ' +
  'It only adds new label files to the game\'s maps folder and never changes a map the game ships. Nothing in memory, nothing on the network.'

const HOW_TO_VIEW =
  'In game, open the Map window. Under Layers, Visible, tick 3. Labels from the wiki rarely state a height, so if the map\'s height filter is on, some labels may hide until you turn it off.'

const CREDIT = 'Named mobs from the EverQuest Legends wiki bestiary; quest NPCs and ground spawns from its quest pages. Colours follow the eqmaps.info mapping standards.'

const STATE_TEXT: Record<MapPackState, string> = {
  'no-game': 'No maps folder was found in your EverQuest folder. Check the folder above.',
  'not-installed': 'Not installed.',
  installed: 'Installed and up to date.',
  'needs-reapply': 'Some label files are gone or were changed, probably by a game patch. Update to put them back.',
  outdated: 'Installed. EQ Zera now has newer labels: Update to write them.'
}

interface PackActions {
  view: MapPackView | null
  busy: boolean
  message: { text: string; bad: boolean } | null
  install: () => void
  accept: () => void
  remove: () => void
}

function useMapPack(): PackActions {
  const [view, setView] = useState<MapPackView | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<PackActions['message']>(null)
  useEffect(() => {
    let alive = true
    void window.eq.getMapPack().then((v) => {
      if (alive) setView(v)
    })
    return () => {
      alive = false
    }
  }, [])
  const run = useCallback((action: () => Promise<MapPackResult>) => {
    setBusy(true)
    setMessage(null)
    void action()
      .then((r) => {
        setView(r.view)
        setMessage({ text: r.message, bad: !r.ok })
      })
      .finally(() => setBusy(false))
  }, [])
  const install = useCallback(() => run(() => window.eq.installMapPack()), [run])
  const accept = useCallback(() => {
    void window.eq.acceptMapPack().then((v) => {
      setView(v)
      install()
    })
  }, [install])
  const remove = useCallback(() => run(() => window.eq.removeMapPack()), [run])
  return { view, busy, message, install, accept, remove }
}

/** "1,234 labels in 98 zones: ..." — what an install writes, before it is pressed. */
export function plannedText(v: MapPackView): string {
  const p = v.planned
  if (p.labels === 0) return 'There are no labels to add for the maps in this install.'
  const n = (x: number): string => x.toLocaleString('en-US')
  const left = p.alreadyOnMap > 0 ? ` ${n(p.alreadyOnMap)} already on the game's own map are left out.` : ''
  return (
    `${n(p.labels)} labels in ${n(p.zones)} zones: ${n(p.mobs)} named mobs, ${n(p.questNpcs)} quest NPCs and ` +
    `${n(p.groundSpawns)} quest ground spawns.${left}`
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

function PackButtons({ s, confirm }: { s: PackActions; confirm: (c: Confirming) => void }): JSX.Element | null {
  const v = s.view
  if (!v || v.state === 'no-game') return null
  const installed = v.installedFiles > 0
  const blocked = s.busy || v.eqRunning
  return (
    <Stack direction="row" spacing={1}>
      <Button
        size="small"
        variant="contained"
        disabled={blocked || (v.planned.labels === 0 && !installed)}
        data-testid="map-pack-install"
        onClick={() => (v.accepted ? s.install() : confirm('accept'))}
      >
        {installed ? 'Update' : 'Install'}
      </Button>
      {installed && (
        <Button size="small" color="error" disabled={blocked} data-testid="map-pack-remove" onClick={() => confirm('remove')}>
          Remove
        </Button>
      )}
    </Stack>
  )
}

function PackControls({ s }: { s: PackActions }): JSX.Element {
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
        text="Remove EQ Zera's map labels? Only the files EQ Zera wrote are taken out; the game's own maps are not touched."
        yes="Remove"
        onNo={no}
        onYes={answer(s.remove)}
      />
    )
  }
  return <PackButtons s={s} confirm={setConfirming} />
}

function StateLines({ view }: { view: MapPackView | null }): JSX.Element {
  if (!view) return <Typography variant="body2">Checking your maps folder...</Typography>
  const when = view.installedAt && view.installedFiles > 0 ? ` Written ${new Date(view.installedAt).toLocaleString()}.` : ''
  const skipped = view.skippedZones.length
  return (
    <Stack spacing={0.5}>
      <Typography variant="body2" data-testid="map-pack-state" color={view.state === 'needs-reapply' ? 'warning.main' : 'text.primary'}>
        {STATE_TEXT[view.state]}
        {when}
      </Typography>
      {view.state !== 'no-game' && (
        <Typography variant="body2" data-testid="map-pack-counts">
          {plannedText(view)}
        </Typography>
      )}
      {skipped > 0 && (
        <Typography variant="caption" color="text.secondary" data-testid="map-pack-skipped">
          {`Skipped ${String(skipped)} zone(s) whose layer 3 already holds other labels: ${view.skippedZones.join(', ')}.`}
        </Typography>
      )}
      {view.eqRunning && (
        <Typography variant="caption" color="warning.main">
          EverQuest is running. Close the game to install or remove.
        </Typography>
      )}
    </Stack>
  )
}

export function MapPackSetting(): JSX.Element {
  const s = useMapPack()
  return (
    <Stack spacing={1.25} data-testid="pref-map-pack">
      <Typography variant="body2">{WHAT_IT_DOES}</Typography>
      <Alert severity="warning" data-testid="map-pack-disclaimer">
        {MAP_PACK_DISCLAIMER}
      </Alert>
      <StateLines view={s.view} />
      <PackControls s={s} />
      {s.message && (
        <Typography variant="body2" color={s.message.bad ? 'error' : 'success.main'} data-testid="map-pack-message">
          {s.message.text}
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary" data-testid="map-pack-howto">
        {HOW_TO_VIEW}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {CREDIT}
      </Typography>
    </Stack>
  )
}

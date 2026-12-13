// UiSkinStaleNotice - the launch toast for an OUT OF DATE in-game skin (src/main/uiSkin/,
// docs/plans/eql-ui-skin.md).
//
// WHY IT EXISTS. The skin is a copy of the game's default skin taken at build time, and its
// EQUI.xml is the list of windows the client loads. When a game patch adds a window (Collections,
// 2026-12-01) the copy does not list it, so the window and its button simply never appear in game.
// The Preferences card already said "Out of date", but nobody reads Preferences after a patch.
//
// WHAT IT DOES. Asked once at launch: shown only while the skin is `stale`. A player who already
// accepted the skin notice (anyone with a built skin did) can update from here; anyone else is sent
// to the card. Closing hides it for this launch only, so the next launch asks again until the skin
// is current or removed. Never a modal, no auto-hide, clickaway ignored.
//
// WHERE IT SITS. The same left gutter as GameFileNotice, stacked above it when that line shows.

import { type JSX, useCallback, useEffect, useState } from 'react'
import { Alert, Button, Snackbar } from '@mui/material'
import { UI_SKIN_COMMAND, type UiSkinView } from '@shared/uiSkin'
import { BAND_CLEARANCE, GUTTER_LEFT, useGameFileHealth } from './GameFileNotice'

/** A one or two line filled Alert is about 64px tall; this keeps a gap above the game-file line. */
const STACK_STEP = 76

type Phase = 'stale' | 'building' | 'done' | 'failed' | 'closed'

function useStaleSkin(): UiSkinView | null {
  const [view, setView] = useState<UiSkinView | null>(null)
  useEffect(() => {
    let alive = true
    void window.eq
      .getUiSkin()
      .then((v) => {
        if (alive) setView(v)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  return view
}

const STALE_TEXT =
  'Your EQZera in-game skin is out of date. A game patch changed the default skin, so windows it added (like Collections) will not show in game until the skin is updated.'

export function UiSkinStaleNotice(): JSX.Element | null {
  const view = useStaleSkin()
  const gameFileLine = useGameFileHealth()?.notice ?? null
  const [phase, setPhase] = useState<Phase>('stale')
  const [error, setError] = useState('')

  const update = useCallback(() => {
    setPhase('building')
    void window.eq
      .buildUiSkin()
      .then((r) => {
        if (r.ok) setPhase('done')
        else {
          setError(r.error)
          setPhase('failed')
        }
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e))
        setPhase('failed')
      })
  }, [])

  if (view?.state !== 'stale' || phase === 'closed') return null
  const close = (): void => setPhase('closed')

  let body: JSX.Element
  if (phase === 'done') {
    body = (
      <Alert severity="success" variant="filled" onClose={close} sx={{ alignItems: 'center', maxWidth: 460 }}>
        <span data-testid="ui-skin-stale-text">
          Skin updated. Type <b>{UI_SKIN_COMMAND}</b> in game to load it.
        </span>
      </Alert>
    )
  } else if (phase === 'failed') {
    body = (
      <Alert severity="error" variant="filled" onClose={close} sx={{ alignItems: 'center', maxWidth: 460 }}>
        <span data-testid="ui-skin-stale-text">The skin update failed: {error}. Try again from Preferences, In-game UI.</span>
      </Alert>
    )
  } else {
    const action = view.accepted ? (
      <Button color="inherit" size="small" disabled={phase === 'building'} onClick={update} data-testid="ui-skin-stale-update">
        {phase === 'building' ? 'Updating...' : 'Update skin'}
      </Button>
    ) : undefined
    body = (
      <Alert severity="warning" variant="filled" onClose={close} action={action} sx={{ alignItems: 'center', maxWidth: 460 }}>
        <span data-testid="ui-skin-stale-text">
          {STALE_TEXT}
          {view.accepted ? '' : ' Update it from Preferences, In-game UI.'}
        </span>
      </Alert>
    )
  }

  const bottom = BAND_CLEARANCE + (gameFileLine ? STACK_STEP : 0)
  return (
    <Snackbar
      open
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      // Per breakpoint for the same reason as GameFileNotice: MUI's (min-width: 600px) anchor rule
      // beats a flat sx value.
      sx={{
        left: { xs: GUTTER_LEFT, sm: GUTTER_LEFT },
        right: { xs: 'auto', sm: 'auto' },
        bottom: { xs: bottom, sm: bottom }
      }}
      data-testid="ui-skin-stale-notice"
    >
      {body}
    </Snackbar>
  )
}

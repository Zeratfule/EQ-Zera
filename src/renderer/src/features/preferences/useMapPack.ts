// useMapPack — the Brewall map pack card's state: the view main answers, progress pushes, and the
// four actions. Main does every network and file operation; this only asks and shows.

import { useCallback, useEffect, useState } from 'react'
import type { MapPackProgress, MapPackResult, MapPackView } from '@shared/mapPack'

export interface MapPackMessage {
  text: string
  ok: boolean
  /** The message follows a successful install or update: show the in-game step with it. */
  installed: boolean
}

export interface MapPackActions {
  view: MapPackView | null
  progress: MapPackProgress | null
  working: boolean
  message: MapPackMessage | null
  check: () => void
  install: () => void
  accept: () => void
  remove: () => void
  forget: () => void
}

/** How often the card re-asks while it is open, so Install re-enables once the game is closed. */
const REFRESH_MS = 15_000

export function useMapPack(): MapPackActions {
  const [view, setView] = useState<MapPackView | null>(null)
  const [progress, setProgress] = useState<MapPackProgress | null>(null)
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState<MapPackMessage | null>(null)

  useEffect(() => {
    let alive = true
    void window.eq.getMapPack().then((v) => {
      if (alive) setView(v)
    })
    const off = window.eq.onMapPackProgress(setProgress)
    return () => {
      alive = false
      off()
    }
  }, [])

  // Re-ask when the window comes back into focus (the player just closed the game) and every
  // REFRESH_MS while the card is open; never while a change is running.
  useEffect(() => {
    if (working) return
    let alive = true
    const refresh = (): void => {
      void window.eq.getMapPack().then((v) => {
        if (alive) setView(v)
      })
    }
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, REFRESH_MS)
    return () => {
      alive = false
      window.removeEventListener('focus', refresh)
      window.clearInterval(timer)
    }
  }, [working])

  const run = useCallback((action: () => Promise<MapPackResult>, isInstall: boolean) => {
    setWorking(true)
    setMessage(null)
    setProgress(null)
    void action()
      .then((r) => {
        setView(r.view)
        setMessage({ text: r.message, ok: r.ok, installed: r.ok && isInstall })
      })
      .finally(() => {
        setWorking(false)
        setProgress(null)
      })
  }, [])

  const check = useCallback(() => run(() => window.eq.checkMapPack(), false), [run])
  const install = useCallback(() => run(() => window.eq.installMapPack(), true), [run])
  const remove = useCallback(() => run(() => window.eq.removeMapPack(), false), [run])
  const forget = useCallback(() => run(() => window.eq.forgetMapPack(), false), [run])
  const accept = useCallback(() => {
    void window.eq.acceptMapPack().then((v) => {
      setView(v)
      install()
    })
  }, [install])
  return { view, progress, working, message, check, install, accept, remove, forget }
}

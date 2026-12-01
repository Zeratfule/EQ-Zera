// ItemEffectTooltip — hover an item's effect line, read what the effect does (owner, 2026-12-01:
// "all of the weapon effects like combat effect, worn effect, etc. to have a mouse over tooltip
// that tells you what that effect does").
//
// ONE COMPONENT, EVERY ITEM SURFACE: it wraps the effect line inside `ItemWindow`'s EffectsBlock,
// which is the one place an item's effects are drawn - the Loot drill-down, the Items tab, the
// gear and planner cards, the character sheet and every item hover card all render through it.
//
// WHAT IT SAYS: the line's own facts first (what the socket means, level, casting time, cooldown,
// proc rate - `shared/itemEffectInfo.ts`), then the spell card for the spell behind it, which is
// the existing `SpellCardBody` over the existing `spells:detail` lookup and cache (no second copy
// of the spell data, no second card). When no spell page answers, or the page's effect list is a
// placeholder, the card asks main to decode the row from the player's own spells_us.txt
// (main/resist/clientSpellRows.ts) and shows it under "From the game's spell file". Only when that
// is unavailable too does it say "No effect description known for <name>": never invented text.
//
// MAIN WINDOW ONLY. The lookup is `window.eq.lookupSpell`; the overlay bundle has no such bridge
// and its hover cards are click-through (`pointerEvents: none`), so nothing there could be hovered
// anyway. Where the bridge is absent the line renders exactly as it always has.
//
// FETCH-ON-OPEN: MUI mounts a Tooltip's title only while it is open, so a window full of effect
// lines costs zero IPC calls until one is pointed at (the SpellCard precedent).

import { type JSX, type ReactElement, useEffect, useState } from 'react'
import { EFFECT_LABEL, type ItemEffect } from '@shared/itemStats'
import { effectSpellCandidates, itemEffectFacts, knownSpellEffectLines } from '@shared/itemEffectInfo'
import type { SpellDetail } from '@shared/spellDetail'
import type { ClientSpellEffects } from '@shared/clientSpellEffects'
import { CARD_LABEL, CARD_MONO, CardSection, LABEL_STYLE, TEXT_STYLE } from './hoverCards'
import { freshRecord, lookupSpellCached, SpellCardBody } from './SpellCard'
import { Tooltip } from './Tooltip'

/** The effect-line magenta, respelled (EQ_ITEM_COLORS.effect) so this file does not import ItemWindow. */
const EFFECT_COLOR = '#f08ae0'

/** True in the main window, where main answers spell lookups. */
function spellLookupAvailable(): boolean {
  const eq = (window as { eq?: { lookupSpell?: unknown } }).eq
  return typeof eq?.lookupSpell === 'function'
}

/** The first spelling of the effect name the spell catalog knows, asked in order. Null = none. */
async function resolveEffect(name: string): Promise<SpellDetail | null> {
  for (const candidate of effectSpellCandidates(name)) {
    const d = await lookupSpellCached(candidate)
    if (d?.found) return d
  }
  return null
}

/**
 * The client file's answers this window has already had, by effect name. The file only changes when
 * the game patches, so a per-window memo is enough; a failed IPC call is not remembered.
 */
const CLIENT_ANSWERS = new Map<string, ClientSpellEffects | null>()

const needsClient = (wiki: SpellDetail | null): boolean => knownSpellEffectLines(wiki?.effects).length === 0

/**
 * The client file's decoded lines, asked ONLY when the wiki gave no effect text (a missing page or
 * the `NYF` placeholder). Never rejects; a failure is null.
 */
async function clientFallback(name: string, wiki: SpellDetail | null): Promise<ClientSpellEffects | null> {
  if (!needsClient(wiki)) return null
  if (CLIENT_ANSWERS.has(name)) return CLIENT_ANSWERS.get(name) ?? null
  try {
    const answer = await window.eq.clientSpellEffects(name)
    CLIENT_ANSWERS.set(name, answer)
    return answer
  } catch {
    return null
  }
}

interface EffectState {
  data: SpellDetail | null
  client: ClientSpellEffects | null
  loading: boolean
}

/**
 * The whole answer from what is already cached, or null when something still has to be asked.
 * This is what keeps a re-hover from flashing "Looking up…" over a card already read.
 */
function peekEffect(name: string): EffectState | null {
  let data: SpellDetail | null = null
  for (const c of effectSpellCandidates(name)) {
    const hit = freshRecord(c)
    if (hit === null) return null
    if (hit.found) {
      data = hit
      break
    }
  }
  if (!needsClient(data)) return { data, client: null, loading: false }
  if (!CLIENT_ANSWERS.has(name)) return null
  return { data, client: CLIENT_ANSWERS.get(name) ?? null, loading: false }
}

const LOADING: EffectState = { data: null, client: null, loading: true }

function useEffectSpell(name: string): EffectState {
  const [state, setState] = useState<EffectState>(() => peekEffect(name) ?? LOADING)
  useEffect(() => {
    let alive = true
    const cached = peekEffect(name)
    setState(cached ?? LOADING)
    if (cached) return
    void resolveEffect(name).then(async (data) => {
      const client = await clientFallback(name, data)
      if (alive) setState({ data, client, loading: false })
    })
    return () => {
      alive = false
    }
  }, [name])
  return state
}

/** The body: the line's facts, then the spell, or the honest "no description known". */
export function ItemEffectCard({ effect }: { effect: ItemEffect }): JSX.Element {
  const { data, client, loading } = useEffectSpell(effect.name)
  const facts = itemEffectFacts(effect)
  const lines = knownSpellEffectLines(data?.effects)
  const clientLines = client?.lines ?? []
  return (
    <div
      data-testid="item-effect-card"
      data-effect={effect.name}
      style={{
        background: 'rgba(15,16,23,0.98)',
        border: `1px solid ${EFFECT_COLOR}`,
        borderRadius: 6,
        padding: 8,
        maxWidth: 340,
        fontFamily: CARD_MONO,
        boxShadow: '0 6px 20px rgba(0,0,0,0.6)'
      }}
    >
      <div style={{ color: EFFECT_COLOR, fontSize: 12, fontWeight: 700 }}>
        {EFFECT_LABEL[effect.kind]}: {effect.name}
      </div>
      {facts.map((f) => (
        <div key={f} style={TEXT_STYLE} data-testid="item-effect-fact">
          {f}
        </div>
      ))}
      {loading && <div style={{ ...LABEL_STYLE, marginTop: 4 }}>Looking up…</div>}
      {clientLines.length > 0 && (
        <CardSection label="From the game's spell file:">
          <div data-testid="item-effect-client">
            {clientLines.map((l, i) => (
              <div key={`${String(i)}:${l}`} style={TEXT_STYLE} data-testid="item-effect-client-line">
                {l}
              </div>
            ))}
          </div>
        </CardSection>
      )}
      {!loading && lines.length === 0 && clientLines.length === 0 && (
        <div style={{ color: CARD_LABEL, fontSize: 10, marginTop: 4 }} data-testid="item-effect-unknown">
          No effect description known for {effect.name}
        </div>
      )}
      {data && (
        <div style={{ marginTop: 6 }}>
          {/* When the game file spoke, its duration is the one shown: the wiki's own duration words
              for the same spell can contradict it (Oathbreaker's Curse: "Instant" vs 54s). */}
          <SpellCardBody
            name={data.name ?? effect.name}
            data={{ ...data, effects: lines, ...(clientLines.length > 0 ? { durationText: undefined } : {}) }}
            loading={false}
          />
        </div>
      )}
    </div>
  )
}

/** Same transparent-popper dressing as the spell card: the card draws its own surface. */
const EFFECT_CARD_SLOT_PROPS = {
  tooltip: { sx: { p: 0, bgcolor: 'transparent', maxWidth: 'none' } }
} as const

/**
 * The effect line's text as the item window prints it (`Combat Effect: X (Req Level 45)`), wearing
 * its tooltip. An inline span, so the window's layout does not move.
 */
export function ItemEffectText({ effect: e }: { effect: ItemEffect }): JSX.Element {
  return (
    <ItemEffectTooltip effect={e}>
      <span data-testid="item-effect-line" tabIndex={0}>
        {EFFECT_LABEL[e.kind]}: {e.name}
        {e.reqLevel !== undefined ? ` (Req Level ${String(e.reqLevel)})` : e.detail ? ` (${e.detail})` : ''}
      </span>
    </ItemEffectTooltip>
  )
}

/**
 * Hover the line → the card. Where no spell lookup exists (the overlay bundle) the child is
 * returned untouched, so the line stays the plain text it always was.
 */
export function ItemEffectTooltip({ effect, children }: { effect: ItemEffect; children: ReactElement }): JSX.Element {
  if (!spellLookupAvailable()) return children
  return (
    <Tooltip
      title={<ItemEffectCard effect={effect} />}
      placement="right-start"
      disableInteractive
      enterDelay={250}
      enterNextDelay={250}
      leaveDelay={60}
      slotProps={EFFECT_CARD_SLOT_PROPS}
    >
      {children}
    </Tooltip>
  )
}

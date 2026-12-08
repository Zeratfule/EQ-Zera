// GuideInputs — the Level Guide's controls: level, three class slots, gear, solo/group, and a
// Reset that returns the level and trio to what the log says.

import { type JSX, useState } from 'react'
import { Button, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { CLASS_ABBRS, isClassAbbr } from '@shared/classCombo'
import { classDisplayName } from '@shared/spellLevels'
import { GEAR_ADVICE, GEAR_TIERS, gearChoice, tierText } from '@shared/levelingGuide/advice'
import { clampLevel } from '@shared/levelingGuide/form'
import type { TrioSlot } from '@shared/levelingGuide/roles'
import type { GearTier, PlayMode } from '@shared/levelingGuide/types'
import type { GuideInputs as Inputs } from './useGuideInputs'

const UNKNOWN = ''

function ClassSlot(p: { index: number; value: TrioSlot; onPick: (index: number, v: TrioSlot) => void }): JSX.Element {
  return (
    <TextField
      select
      size="small"
      label={`Class ${String(p.index + 1)}`}
      value={p.value ?? UNKNOWN}
      onChange={(e) => p.onPick(p.index, isClassAbbr(e.target.value) ? e.target.value : null)}
      sx={{ minWidth: 140 }}
      data-testid={`levelguide-class-${String(p.index)}`}
      // The empty value is the "Unknown" option, so an unset slot says so instead of a bare label.
      slotProps={{
        inputLabel: { shrink: true },
        select: { displayEmpty: true, MenuProps: { slotProps: { paper: { sx: { maxHeight: 360 } } } } }
      }}
    >
      <MenuItem value={UNKNOWN}>Unknown</MenuItem>
      {CLASS_ABBRS.map((c) => (
        <MenuItem key={c} value={c}>
          {classDisplayName(c)}
        </MenuItem>
      ))}
    </TextField>
  )
}

/**
 * The level box keeps its OWN text, so it can be emptied while typing. A text that parses to a level
 * commits at once (clamped to 1-55); leaving the box with anything else puts the last good level
 * back. A level changed from outside (Reset, the log) replaces the text.
 */
function LevelField({ level, onCommit }: { level: number; onCommit: (n: number) => void }): JSX.Element {
  const [text, setText] = useState(String(level))
  const [shown, setShown] = useState(level)
  if (shown !== level) {
    setShown(level)
    setText(String(level))
  }
  return (
    <TextField
      size="small"
      type="number"
      label="Level"
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const n = clampLevel(Number.parseInt(e.target.value, 10))
        if (n !== null) onCommit(n)
      }}
      onBlur={() => setText(String(level))}
      slotProps={{ htmlInput: { min: 1, max: 50, 'data-testid': 'levelguide-level' } }}
      sx={{ width: 90 }}
    />
  )
}

/** "Following your level 50 and your detected classes." - or, with no level in the log yet, says so. */
function followingText(level: number | null): string {
  return level === null
    ? 'Following your detected classes. Your log has not stated a level yet, so this starts at 1.'
    : `Following your level ${String(level)} and your detected classes.`
}

/** Where the level and trio defaults came from, and the Reset when either is overridden. */
function Provenance({ inputs }: { inputs: Inputs }): JSX.Element {
  const { stated, override, reset } = inputs
  const changed = override.level !== null || override.trio !== null
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
      <Typography variant="caption" color="text.secondary" data-testid="levelguide-provenance">
        {changed ? 'Showing your own picks.' : followingText(stated.level)}
      </Typography>
      {changed && (
        <Button size="small" onClick={reset} data-testid="levelguide-reset">
          Back to my character
        </Button>
      )}
    </Stack>
  )
}

export default function GuideInputs({ inputs }: { inputs: Inputs }): JSX.Element {
  const { level, trio, prefs, setPrefs, setLevel, setTrio } = inputs
  const gear = gearChoice(prefs.gear)
  const onPick = (index: number, v: TrioSlot): void => setTrio(trio.map((s, i) => (i === index ? v : s)))
  return (
    <Paper variant="outlined" sx={{ p: 2 }} data-testid="levelguide-inputs">
      <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', alignItems: 'center' }} useFlexGap>
        <LevelField level={level} onCommit={setLevel} />
        {trio.map((slot, i) => (
          <ClassSlot key={i} index={i} value={slot} onPick={onPick} />
        ))}
        <TextField
          select
          size="small"
          label="Gear"
          value={prefs.gear}
          onChange={(e) => setPrefs({ ...prefs, gear: e.target.value as GearTier })}
          sx={{ minWidth: 170 }}
          data-testid="levelguide-gear"
        >
          {GEAR_TIERS.map((g) => (
            <MenuItem key={g.id} value={g.id}>
              {g.label}
            </MenuItem>
          ))}
        </TextField>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={prefs.mode}
          onChange={(_e, v: PlayMode | null) => {
            if (v) setPrefs({ ...prefs, mode: v })
          }}
        >
          <ToggleButton value="solo" data-testid="levelguide-mode-solo">
            Solo
          </ToggleButton>
          <ToggleButton value="group" data-testid="levelguide-mode-group">
            Group
          </ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <Stack spacing={0.5} sx={{ mt: 1.5 }}>
        <Provenance inputs={inputs} />
        <Typography variant="body2" data-testid="levelguide-tier">
          {`Suggested difficulty for ${gear.label.toLowerCase()}: ${tierText(gear)}.`}
        </Typography>
        <Typography variant="caption" color="text.secondary" data-testid="levelguide-tier-advice">
          {GEAR_ADVICE}
        </Typography>
      </Stack>
    </Paper>
  )
}

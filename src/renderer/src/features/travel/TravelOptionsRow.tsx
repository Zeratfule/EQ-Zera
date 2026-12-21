// TravelOptionsRow - avoid boats, avoid zones, Kunark, quest doors, and the self-only travel
// switches (all off by default: nobody else ports you, and your own ports are opt-in).

import type { JSX } from 'react'
import { Autocomplete, Checkbox, FormControlLabel, Stack, TextField, Tooltip, Typography } from '@mui/material'
import { kunarkIsOut } from '../../../../shared/kunarkLaunch'
import { kunarkToggleText } from '../../../../shared/travel/kunarkEdges'
import type { TravelOptions } from '../../../../shared/travel/options'
import { filterZonePicks, picksFor, type ZonePick } from '../../../../shared/travel/zonePicks'

type BoolKey = 'avoidBoats' | 'questDoors' | 'gate' | 'origin' | 'wizardPorts' | 'druidPorts' | 'showLevels'

function Toggle({
  k,
  label,
  hint,
  options,
  onChange
}: {
  k: BoolKey
  label: string
  hint?: string
  options: TravelOptions
  onChange: (o: TravelOptions) => void
}): JSX.Element {
  const box = (
    <FormControlLabel
      data-testid={`travel-opt-${k}`}
      control={<Checkbox size="small" checked={options[k]} onChange={(e) => onChange({ ...options, [k]: e.target.checked })} />}
      label={<Typography variant="body2">{label}</Typography>}
    />
  )
  return hint === undefined ? box : <Tooltip title={hint}>{box}</Tooltip>
}

/** The class port switches use the class's whole port list for the era, never the spellbook. */
const PORT_HINT = (cls: string): string =>
  `Uses every port a ${cls} gets in the current era (Kunark ports once Kunark is out). It does not read your spellbook, so turn it off if you have not scribed them.`

/**
 * Kunark follows the calendar, not the user: off until Rulers of Kunark opens (Dec 8, 2026), on
 * from that day, with a caption that says where the routes come from (kunarkEdges.ts).
 */
function KunarkToggle({ nowMs }: { nowMs: number }): JSX.Element {
  return (
    <Stack data-testid="travel-opt-kunark">
      <FormControlLabel
        disabled
        control={<Checkbox size="small" checked={kunarkIsOut(nowMs)} />}
        label={<Typography variant="body2">Include Kunark zones</Typography>}
      />
      <Typography variant="caption" color="text.secondary" sx={{ mt: -0.75, ml: 4, maxWidth: 360 }}>
        {kunarkToggleText(nowMs)}
      </Typography>
    </Stack>
  )
}

function OneZone({
  label,
  picks,
  value,
  onPick,
  testId
}: {
  label: string
  picks: ZonePick[]
  value: string | null
  onPick: (z: string | null) => void
  testId: string
}): JSX.Element {
  return (
    <Autocomplete
      size="small"
      options={picks}
      value={picks.find((p) => p.short === value) ?? null}
      onChange={(_e, next: ZonePick | null) => onPick(next?.short ?? null)}
      getOptionLabel={(o) => o.name}
      isOptionEqualToValue={(a, b) => a.short === b.short}
      filterOptions={(opts, state) => filterZonePicks(opts, state.inputValue)}
      sx={{ width: 220 }}
      renderInput={(params) => <TextField {...params} label={label} slotProps={{ htmlInput: { ...params.inputProps, 'data-testid': testId } }} />}
    />
  )
}

export default function TravelOptionsRow({
  options,
  picks,
  nowMs,
  onChange
}: {
  options: TravelOptions
  picks: ZonePick[]
  nowMs: number
  onChange: (o: TravelOptions) => void
}): JSX.Element {
  const avoided = picksFor(picks, options.avoidZones)
  const common = { options, onChange }
  return (
    <Stack spacing={1} data-testid="travel-options">
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Toggle k="avoidBoats" label="Avoid boats" {...common} />
        <KunarkToggle nowMs={nowMs} />
        <Toggle k="questDoors" label="I have done the quests for locked doors" {...common} />
        <Toggle k="showLevels" label="Show mob levels" {...common} />
        <Autocomplete
          multiple
          size="small"
          options={picks}
          value={avoided}
          onChange={(_e, next: ZonePick[]) => onChange({ ...options, avoidZones: next.map((p) => p.short) })}
          getOptionLabel={(o) => o.name}
          isOptionEqualToValue={(a, b) => a.short === b.short}
          filterOptions={(opts, state) => filterZonePicks(opts, state.inputValue)}
          sx={{ flex: '1 1 260px', minWidth: 220 }}
          renderInput={(params) => (
            <TextField {...params} label="Avoid zones" slotProps={{ htmlInput: { ...params.inputProps, 'data-testid': 'travel-avoid' } }} />
          )}
        />
      </Stack>
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography variant="caption" color="text.secondary">
          Your own travel (off unless you turn it on):
        </Typography>
        <Toggle k="gate" label="Gate" {...common} />
        {options.gate && <OneZone label="Bound in" picks={picks} value={options.bind} onPick={(z) => onChange({ ...options, bind: z })} testId="travel-bind" />}
        <Toggle k="origin" label="Origin" {...common} />
        {options.origin && <OneZone label="Home city" picks={picks} value={options.home} onPick={(z) => onChange({ ...options, home: z })} testId="travel-home" />}
        <Toggle k="wizardPorts" label="Wizard ports" hint={PORT_HINT('wizard')} {...common} />
        <Toggle k="druidPorts" label="Druid ports" hint={PORT_HINT('druid')} {...common} />
      </Stack>
    </Stack>
  )
}

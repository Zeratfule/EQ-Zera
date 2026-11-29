// TravelOptionsRow - avoid boats, avoid zones, Kunark, quest doors, and the self-only travel
// switches (all off by default: nobody else ports you, and your own ports are opt-in).

import type { JSX } from 'react'
import { Autocomplete, Checkbox, FormControlLabel, Stack, TextField, Typography } from '@mui/material'
import { KUNARK_NOT_YET } from '../../../../shared/travel/eqlEdges'
import type { TravelOptions } from '../../../../shared/travel/options'
import { filterZonePicks, picksFor, type ZonePick } from '../../../../shared/travel/zonePicks'

type BoolKey = 'avoidBoats' | 'questDoors' | 'gate' | 'origin' | 'wizardPorts' | 'druidPorts' | 'showLevels'

function Toggle({ k, label, options, onChange }: { k: BoolKey; label: string; options: TravelOptions; onChange: (o: TravelOptions) => void }): JSX.Element {
  return (
    <FormControlLabel
      data-testid={`travel-opt-${k}`}
      control={<Checkbox size="small" checked={options[k]} onChange={(e) => onChange({ ...options, [k]: e.target.checked })} />}
      label={<Typography variant="body2">{label}</Typography>}
    />
  )
}

/** Shown, and off, until an entrance into Kunark is announced (eqlEdges.ts KUNARK_CLOSED). */
function KunarkToggle(): JSX.Element {
  return (
    <Stack data-testid="travel-opt-kunark">
      <FormControlLabel disabled control={<Checkbox size="small" checked={false} />} label={<Typography variant="body2">Include Kunark zones</Typography>} />
      <Typography variant="caption" color="text.secondary" sx={{ mt: -0.75, ml: 4 }}>
        {KUNARK_NOT_YET}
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
  onChange
}: {
  options: TravelOptions
  picks: ZonePick[]
  onChange: (o: TravelOptions) => void
}): JSX.Element {
  const avoided = picksFor(picks, options.avoidZones)
  const common = { options, onChange }
  return (
    <Stack spacing={1} data-testid="travel-options">
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Toggle k="avoidBoats" label="Avoid boats" {...common} />
        <KunarkToggle />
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
        <Toggle k="wizardPorts" label="My wizard ports" {...common} />
        <Toggle k="druidPorts" label="My druid ports" {...common} />
      </Stack>
    </Stack>
  )
}

// TravelPickers - the From and To zone pickers and the swap button.

import type { JSX } from 'react'
import { Autocomplete, Button, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material'
import { filterZonePicks, type ZonePick } from '../../../../shared/travel/zonePicks'
import type { TravelState } from './useTravel'

function ZonePicker({
  label,
  picks,
  value,
  onPick,
  testId,
  helper
}: {
  label: string
  picks: ZonePick[]
  value: string | null
  onPick: (z: string | null) => void
  testId: string
  helper?: string
}): JSX.Element {
  const picked = picks.find((p) => p.short === value) ?? null
  return (
    <Autocomplete
      size="small"
      autoHighlight
      openOnFocus
      options={picks}
      value={picked}
      onChange={(_e, next: ZonePick | null) => onPick(next?.short ?? null)}
      getOptionLabel={(o) => o.name}
      isOptionEqualToValue={(a, b) => a.short === b.short}
      filterOptions={(opts, state) => filterZonePicks(opts, state.inputValue)}
      renderOption={(props, o) => (
        <li {...props} key={o.short}>
          <Stack>
            <Typography variant="body2">{o.name}</Typography>
            {o.closed !== null && (
              <Typography variant="caption" color="text.secondary">
                {o.closed}
              </Typography>
            )}
          </Stack>
        </li>
      )}
      noOptionsText="No zone matches."
      sx={{ flex: '1 1 240px', minWidth: 200 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          helperText={helper}
          slotProps={{ htmlInput: { ...params.inputProps, 'data-testid': testId } }}
        />
      )}
    />
  )
}

export default function TravelPickers({ state }: { state: TravelState }): JSX.Element {
  const { picks, from, to, setFrom, setTo, swap, fromIsHere, toIsHere, here, followHere } = state
  return (
    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <ZonePicker
        label="From"
        picks={picks}
        value={from}
        onPick={setFrom}
        testId="travel-from"
        {...(fromIsHere ? { helper: 'Where you are now' } : {})}
      />
      {here !== null && !fromIsHere && (
        <Button size="small" onClick={followHere} data-testid="travel-use-here" sx={{ mt: 0.75 }}>
          Use where I am
        </Button>
      )}
      <Tooltip title="Swap From and To">
        <span>
          <IconButton aria-label="Swap From and To" onClick={swap} data-testid="travel-swap" sx={{ mt: 0.5 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <path d="M7 4v14M3 14l4 4 4-4M17 20V6M13 10l4-4 4 4" />
            </svg>
          </IconButton>
        </span>
      </Tooltip>
      <ZonePicker label="To" picks={picks} value={to} onPick={setTo} testId="travel-to" {...(toIsHere ? { helper: 'Where you are now' } : {})} />
    </Stack>
  )
}

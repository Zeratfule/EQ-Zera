// items/ItemsFilterBar.tsx — the Items tab's search box and its six dropdowns.
//
// THE DROPDOWNS ARE A GRID, NOT A TOOLBAR. Six selects do not fit one `nowrap` row at the
// window's minimum width, and a toolbar that wraps silently grows; a grid of equal cells is a
// stated shape that reflows to fewer columns as the pane narrows and never scrolls sideways.
//
// Every option list is the corpus's own (main's `itemBrowseFacets`), and each label's count is
// how many items in the WHOLE corpus carry that value on its own. The counts do not follow the
// other dropdowns or the typed name, so a combination ("Shield" + "2H Slashing") can still come
// back empty; the summary line says so when it does.

import type { JSX } from 'react'
import { Box, Button, MenuItem, Stack, TextField } from '@mui/material'
import { sanitizeItemFilters, type ItemBrowseFacets, type ItemFacetOption, type ItemFilters } from '@shared/itemBrowse'

interface FilterSpec {
  field: keyof ItemFilters
  label: string
  any: string
  options: (f: ItemBrowseFacets) => ItemFacetOption[]
}

/** The six dropdowns, in the order a player narrows: what kind, where it goes, who can use it. */
const FILTERS: readonly FilterSpec[] = [
  { field: 'category', label: 'Category', any: 'Any category', options: (f) => f.categories },
  { field: 'slot', label: 'Slot', any: 'Any slot', options: (f) => f.slots },
  { field: 'weapon', label: 'Weapon type', any: 'Any weapon type', options: (f) => f.weapons },
  { field: 'cls', label: 'Usable by class', any: 'Any class', options: (f) => f.classes },
  { field: 'race', label: 'Usable by race', any: 'Any race', options: (f) => f.races },
  { field: 'era', label: 'Era', any: 'Any era', options: (f) => f.eras }
]

const count = (n: number): string => n.toLocaleString('en-US')

function FilterSelect({
  spec,
  facets,
  value,
  onChange
}: {
  spec: FilterSpec
  facets: ItemBrowseFacets | null
  value: string
  onChange: (v: string) => void
}): JSX.Element {
  const options = facets === null ? [] : spec.options(facets)
  // A stored value the corpus no longer offers reads as "any" rather than as a blank select.
  const shown = options.some((o) => o.value === value) ? value : ''
  return (
    <TextField
      select
      size="small"
      label={spec.label}
      value={shown}
      disabled={facets === null}
      onChange={(e) => onChange(e.target.value)}
      data-testid={`items-filter-${spec.field}`}
      sx={{ minWidth: 0 }}
      // The label always sits on the border and the empty value reads as its "Any …" option, so an
      // unset dropdown says what it is doing rather than showing a bare label.
      slotProps={{
        inputLabel: { shrink: true },
        select: { displayEmpty: true, MenuProps: { slotProps: { paper: { sx: { maxHeight: 360 } } } } }
      }}
    >
      <MenuItem value="">{spec.any}</MenuItem>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label} ({count(o.count)})
        </MenuItem>
      ))}
    </TextField>
  )
}

export interface ItemsFilterBarProps {
  text: string
  setText: (v: string) => void
  filters: ItemFilters
  setFilters: (f: ItemFilters) => void
  facets: ItemBrowseFacets | null
  /** is anything set — lights the clear-all button */
  active: boolean
  onClear: () => void
}

export default function ItemsFilterBar(props: ItemsFilterBarProps): JSX.Element {
  const { text, setText, filters, setFilters, facets, active, onClear } = props
  return (
    <Stack spacing={1.5} sx={{ mb: 1, flexShrink: 0, minWidth: 0 }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
        <TextField
          size="small"
          label="Search items by name"
          placeholder="e.g. rusty, innoruuk's, cloak of flames"
          value={text}
          onChange={(e) => setText(e.target.value)}
          data-testid="items-search"
          autoFocus
          sx={{ flex: 1, minWidth: 0 }}
        />
        <Button
          size="small"
          variant="outlined"
          disabled={!active}
          onClick={onClear}
          data-testid="items-clear"
          sx={{ flexShrink: 0 }}
        >
          Clear all
        </Button>
      </Stack>
      <Box
        sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 1, minWidth: 0 }}
        data-testid="items-filters"
      >
        {FILTERS.map((spec) => (
          <FilterSelect
            key={spec.field}
            spec={spec}
            facets={facets}
            value={filters[spec.field]}
            onChange={(v) => setFilters(sanitizeItemFilters({ ...filters, [spec.field]: v }))}
          />
        ))}
      </Box>
    </Stack>
  )
}

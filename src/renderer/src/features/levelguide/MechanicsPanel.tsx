// MechanicsPanel — a collapsible list of how leveling works: what the developers have confirmed,
// then what only the community says, each fact with its source.

import type { JSX } from 'react'
import { Accordion, AccordionDetails, AccordionSummary, Stack, Typography } from '@mui/material'
import { COMMUNITY_MECHANICS, OFFICIAL_MECHANICS } from '@shared/levelingGuide/mechanics'
import type { MechanicFact } from '@shared/levelingGuide/types'
import SourceLinks from './SourceLinks'

function FactList({ title, facts, testId }: { title: string; facts: readonly MechanicFact[]; testId: string }): JSX.Element {
  return (
    <Stack spacing={1} data-testid={testId}>
      <Typography variant="subtitle2">{title}</Typography>
      {facts.map((f) => (
        <Stack key={f.id} spacing={0.25} data-testid="levelguide-mechanic" data-fact={f.id}>
          <Typography variant="body2">{f.text}</Typography>
          <SourceLinks sources={f.sources} testId="levelguide-mechanic-sources" />
        </Stack>
      ))}
    </Stack>
  )
}

export default function MechanicsPanel(): JSX.Element {
  return (
    <Accordion variant="outlined" disableGutters data-testid="levelguide-mechanics">
      <AccordionSummary data-testid="levelguide-mechanics-toggle">
        <Typography variant="subtitle2">How leveling works in EQ Legends</Typography>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={2}>
          <FactList title="Confirmed by the developers" facts={OFFICIAL_MECHANICS} testId="levelguide-mechanics-official" />
          <FactList title="Community findings, not official" facts={COMMUNITY_MECHANICS} testId="levelguide-mechanics-community" />
        </Stack>
      </AccordionDetails>
    </Accordion>
  )
}

// HOW TO CLAIM YOUR PETS - the steps, written once and shown in two places: behind the Combat tab's
// "Pet help" button, and in Preferences > Combat. The meter overlay's hint (overlay/petNudgeCard.tsx)
// is one line long and points here by that button's name.
//
// The log never says a pet is yours until the pet answers you, so this is something only the player
// can do. The wording below is the GAME's, read off the EQ Legends client on 2026-12-28 and not off
// an EverQuest guide, because they differ: macros live in the Actions window's "Macros" tab behind
// "New Macro" (classic guides say Socials), and a pet window button takes its command from a
// right-click menu that lists "leader".

import { useState, type JSX, type ReactNode } from 'react'
import { Box, Button, Popover, Stack, Typography } from '@mui/material'
import PetsIcon from '@mui/icons-material/Pets'

/** Typed verbatim in the game; the answer to it is `My leader is <You>.` */
export const PET_LEADER_COMMAND = '/pet who leader'

function Command(): JSX.Element {
  return (
    <Box component="code" sx={{ px: 0.5, borderRadius: 0.5, bgcolor: 'action.selected', userSelect: 'text', whiteSpace: 'nowrap' }}>
      {PET_LEADER_COMMAND}
    </Box>
  )
}

function Way({ title, steps }: { title: string; steps: ReactNode[] }): JSX.Element {
  return (
    <Box>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
        {steps.map((step, i) => (
          <Typography key={i} component="li" variant="body2" color="text.secondary">
            {step}
          </Typography>
        ))}
      </Box>
    </Box>
  )
}

export function PetClaimSteps(): JSX.Element {
  return (
    <Stack spacing={1.25} data-testid="pet-claim-steps">
      <Typography variant="body2">
        The game log does not say a pet is yours until the pet answers you. Order it to attack once, or type{' '}
        <Command />. Do it again when you summon a new pet. Damage it already did gets credited to you.
      </Typography>
      <Way
        title="Easiest: a pet window button"
        steps={[
          'Right-click a button you do not use in the pet window.',
          'Choose leader from the list.',
          'Keep every pet checked, then click the button after you summon.'
        ]}
      />
      <Way
        title="Or make a macro"
        steps={[
          'Open the Actions window and go to the Macros tab.',
          'Click New Macro and give it a name.',
          <>
            Type <Command /> on the first line, then click Accept.
          </>,
          'Drag it to your hotbar.'
        ]}
      />
      <Typography variant="body2" color="text.secondary" data-testid="pet-warder-note">
        Beastlord warders count without this, because their name says whose they are. If you have two or three out, the
        game log gives them all the same name, so EQ Zera shows them as one row with their damage added together.
      </Typography>
    </Stack>
  )
}

export function PetHelpButton(): JSX.Element {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <>
      <Button
        size="small"
        color="inherit"
        data-testid="pet-help"
        startIcon={<PetsIcon sx={{ fontSize: '14px !important' }} />}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ flexShrink: 0, whiteSpace: 'nowrap', textTransform: 'none', py: 0, color: 'text.secondary' }}
      >
        Pet help
      </Button>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Box sx={{ p: 2, maxWidth: 400 }}>
          <PetClaimSteps />
        </Box>
      </Popover>
    </>
  )
}

// ThanksSetting — the Preferences section that says whose pictures these are (JOS-198).
//
// WHY IT EXISTS. Every item icon and every raid-boss portrait in this app was made by, or
// uploaded to, one of two volunteer-run EverQuest wikis. Until this ticket the app fetched them
// at runtime, which at least meant a user could see where they came from in a network log if
// they went looking. Now the bytes SHIP INSIDE THE INSTALLER — 780 files, ~3.75 MB — and nothing
// on screen would say so. Art you redistribute without naming the source is the kind of quiet
// borrowing that is fine right up until it is not, and the people it borrows from are two
// hobbyist wikis that never asked for anything. So the credit is a section a user can find, not
// a line in a file only developers read.
//
// It carries the DISCLOSURE as well as the thanks, because the two are one sentence: the images
// are copies, they are stored in the app, and the app therefore does not phone the wikis to draw
// them. That last clause is also the honest answer to "does this thing talk to the internet",
// which the app answers in several other places and should not contradict here.
//
// The URLs are real links. Both hosts are already on `EXTERNAL_LINK_ALLOWLIST` (security.ts) —
// which is exactly the allowlist that lets `setWindowOpenHandler` hand them to
// `shell.openExternal` — so a credit that names a site can also open it. Nothing here is a new
// permission; the same two hosts have been openable since the mob and item pages linked them.
//
// A SECTION, not a line under Updates, for the same reason What's new and Usage analytics are
// sections: it is a reading surface with no controls, and burying an attribution under something
// else is most of the way back to not making it.

import type { JSX } from 'react'
import { Link, Stack, Typography } from '@mui/material'
import FavoriteIcon from '@mui/icons-material/Favorite'
import type { PrefSection } from './PreferencesView'

/** One credited source: who they are, what of theirs is in the app, and where to find them. */
interface Credit {
  readonly host: string
  readonly url: string
  readonly what: string
}

/**
 * The two wikis, in the order their contribution is visible to a user. Portraits first: they are
 * the pictures somebody actually looks at, and two thirds of the bundle by bytes.
 *
 * This list is checkable rather than decorative — `tests/bundledImages.test.mts` asserts every
 * shipped file's URL passes the runtime host allowlist, which is the same two hosts, so a third
 * source could not arrive without that test going red first.
 */
export const IMAGE_CREDITS: readonly Credit[] = [
  {
    host: 'wiki.project1999.com',
    url: 'https://wiki.project1999.com/',
    what: 'the raid-boss portraits on the Raid targets cards'
  },
  {
    host: 'eqlwiki.com',
    url: 'https://eqlwiki.com/',
    what: 'the item icons throughout loot, inventory and the planner - and the item, spell and quest knowledge behind them'
  }
]

export function ThanksSetting(): JSX.Element {
  return (
    <Stack spacing={1.25} data-testid="prefs-thanks">
      <Typography variant="body2">
        The pictures in this app are not ours. Item icons and boss portraits come from two
        volunteer-run EverQuest wikis, and they are copied into the app when it is built - so they
        are here on your machine, and drawing them never asks those sites for anything.
      </Typography>
      <Stack spacing={1}>
        {IMAGE_CREDITS.map((c) => (
          <Stack key={c.host} spacing={0.25}>
            <Link
              href={c.url}
              target="_blank"
              rel="noreferrer"
              variant="body2"
              data-testid={`prefs-thanks-link-${c.host}`}
            >
              {c.host}
            </Link>
            <Typography variant="caption" color="text.secondary">
              {c.what}
            </Typography>
          </Stack>
        ))}
      </Stack>
      <Typography variant="caption" color="text.secondary">
        Both are run by people who have spent years writing this game down for everyone else, and
        neither is affiliated with this app. If you have ever looked something up mid-raid, you owe
        them one.
      </Typography>
    </Stack>
  )
}

/**
 * WHERE THE MAPS, ROUTES AND GUIDES COME FROM (owner: "lets give credit where it's due"). The
 * Travel tab's zone lines are derived from the ProjectEQ database the EQEmu project publishes;
 * only the facts (where each zone line sits, where it leads) ship, not the database. The map
 * pack installer downloads Brewall's maps from eqmaps.info. The Level Guide stands on the players
 * and guide writers each card links. Only already-allowlisted hosts are links here.
 */
export function DataCreditsSetting(): JSX.Element {
  return (
    <Stack spacing={0.75} data-testid="prefs-data-credits">
      <Typography variant="body2">
        The Travel tab&apos;s zone lines come from the ProjectEQ database, published by the EQEmu
        project, a volunteer effort that has spent two decades mapping how EverQuest fits
        together. Only the facts (where each zone line is and where it leads) are copied into this
        app.
      </Typography>
      <Typography variant="body2">
        The map pack installer downloads Brewall&apos;s maps, the community&apos;s best-known
        EverQuest map set.
      </Typography>
      <Link
        href="https://www.eqmaps.info/eq-map-files/"
        target="_blank"
        rel="noreferrer"
        variant="body2"
        data-testid="prefs-data-credits-brewall"
      >
        eqmaps.info
      </Link>
      <Typography variant="body2" data-testid="prefs-data-credits-wiki">
        Item and mob pages newer than this version come from the EverQuest Legends Wiki&apos;s daily
        data file (eqlwiki.com and its contributors, CC BY-NC-SA 4.0), cut down to what the app shows.
      </Typography>
      <Typography variant="body2">
        The Level Guide is built from what players have measured and written down: eqlwiki.com,
        and the guide writers, video makers and forum posters each card links as its sources.
      </Typography>
      <Typography variant="body2" data-testid="prefs-data-credits-item-scaling">
        Upgraded item stats (the +1 to +10 projections in item windows, the Gear tab and the
        Character sheet) are calculated with a port of the EQLWiki item scaling engine by
        Maergoth (github.com/Maergoth/EQLWiki, MIT licence), which the wiki calibrates against
        in-game screenshots.
      </Typography>
      <Typography variant="caption" color="text.secondary">
        None of them is affiliated with this app.
      </Typography>
    </Stack>
  )
}

/**
 * PEOPLE WHO HAVE SUPPORTED THE APP (owner, 2026-11-29: "Lets add a supporter list"). Names are
 * added only as the owner gives them, exactly as he gives them, newest last. Add a row here and
 * it shows on the card; nothing else reads this list.
 */
export const SUPPORTERS: readonly { readonly name: string; readonly what: string }[] = [
  { name: 'Michael Y.', what: 'bought the first coffee' }
]

export function SupportersSetting(): JSX.Element {
  return (
    <Stack spacing={0.75} data-testid="prefs-supporters">
      <Typography variant="body2">
        EQ Zera is free and made in spare evenings. These people chipped in to keep it going,
        and every one of them is appreciated.
      </Typography>
      <Stack spacing={0.25} component="ul" sx={{ m: 0, pl: 2.5 }}>
        {SUPPORTERS.map((s) => (
          <Typography key={s.name} component="li" variant="body2">
            <b>{s.name}</b>{' '}
            <Typography component="span" variant="caption" color="text.secondary">
              {s.what}
            </Typography>
          </Typography>
        ))}
      </Stack>
      <Typography variant="caption" color="text.secondary">
        Thank you.
      </Typography>
    </Stack>
  )
}

/** The project this one grew from. Named because the licence asks nothing, and honesty does. */
export const UPSTREAM_CREDIT = {
  name: 'EverQuest Companion',
  author: 'Josh Moyers',
  url: 'https://github.com/jmoyers/everquest-companion',
  license: 'FSL-1.1-MIT'
} as const

/**
 * The card that says where the CODE comes from, beside the one that says where the art does.
 * EQ Zera is a fork: the log engine, the meters, the overlays and most of what the app knows how
 * to do began as EverQuest Companion. The FSL-1.1-MIT licence permits the fork and withholds the
 * original's name and marks, which is why this app is called something else; the credit is here
 * because a reader deserves to know whose work they are looking at, not because a file demands it.
 * The link opens because `github.com/jmoyers/everquest-companion` is on the external-link
 * allowlist (security.ts) for exactly this card.
 */
export function BuiltOnSetting(): JSX.Element {
  return (
    <Stack spacing={0.75} data-testid="prefs-built-on">
      <Typography variant="body2">
        EQ Zera is built on {UPSTREAM_CREDIT.name} by {UPSTREAM_CREDIT.author}, which is the
        inspiration for this app and the source it started from. The engine that reads your log,
        the meters, the overlays and most of what this app understands about the game began there.
      </Typography>
      <Link
        href={UPSTREAM_CREDIT.url}
        target="_blank"
        rel="noreferrer"
        variant="body2"
        data-testid="prefs-built-on-link"
      >
        github.com/jmoyers/everquest-companion
      </Link>
      <Typography variant="caption" color="text.secondary">
        Used under the {UPSTREAM_CREDIT.license} licence, which is also the licence this app carries
        (see LICENSE and NOTICE). EQ Zera is not affiliated with or endorsed by the original author.
      </Typography>
    </Stack>
  )
}

/**
 * The section descriptor, beside its own card — the arrangement PerfSetting/GraphicsSetting
 * established, and the reason PreferencesView.tsx only names it in the table.
 */
export function thanksSection(): PrefSection {
  return {
    id: 'thanks',
    label: 'Thanks',
    icon: <FavoriteIcon fontSize="small" />,
    items: [
      {
        id: 'supporters',
        label: 'Supporters',
        keywords: 'thanks supporters supporter donate donation donors coffee venmo support tip',
        content: <SupportersSetting />
      },
      {
        id: 'image-credits',
        label: 'Where the art comes from',
        keywords:
          'thanks credit credits attribution wiki wikis eqlwiki project1999 p99 image images icon icons ' +
          'art portrait portraits picture source sources license attribution offline bundled shipped',
        content: <ThanksSetting />
      },
      {
        id: 'data-credits',
        label: 'Where the maps, routes and guides come from',
        keywords:
          'thanks credit credits attribution projecteq eqemu emulator zone lines travel directions route ' +
          'brewall maps map pack eqmaps level guide leveling sources item scaling upgrade tier maergoth mit',
        content: <DataCreditsSetting />
      },
      {
        id: 'built-on',
        label: 'Built on EverQuest Companion',
        keywords:
          'thanks credit credits attribution fork upstream everquest companion josh moyers license fsl source inspiration base',
        content: <BuiltOnSetting />
      }
    ]
  }
}

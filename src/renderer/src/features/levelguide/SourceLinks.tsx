// SourceLinks — a row of citations. A source with a URL is a link (main opens it in the browser,
// through the security.ts allowlist); a source the app cannot open is named in plain text.

import type { JSX } from 'react'
import { Link, Stack, Typography } from '@mui/material'
import type { GuideSource } from '@shared/levelingGuide/types'

export default function SourceLinks({ sources, testId }: { sources: readonly GuideSource[]; testId: string }): JSX.Element {
  return (
    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'baseline' }} useFlexGap data-testid={testId}>
      <Typography variant="caption" color="text.secondary">
        Sources:
      </Typography>
      {sources.map((s) =>
        s.url ? (
          <Link
            key={s.url}
            href={s.url}
            target="_blank"
            rel="noreferrer"
            variant="caption"
            data-testid="levelguide-source-link"
          >
            {s.label}
          </Link>
        ) : (
          <Typography key={s.label} variant="caption" color="text.secondary">
            {s.label}
          </Typography>
        )
      )}
    </Stack>
  )
}

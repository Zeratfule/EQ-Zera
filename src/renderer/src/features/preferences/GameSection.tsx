// GameSection - Preferences -> Game: the EverQuest install folder, combined character logs, the Luclin character models and
// the Brewall map pack.
// The descriptor lives here rather than in PreferencesView for the same reason the other sections'
// do: that file is at the 400-code-line factoring ceiling.

import SportsEsportsIcon from '@mui/icons-material/SportsEsports'
import { CombinedLogsSetting } from './CombinedLogsSetting'
import { EqFolderSetting } from './EqFolderSetting'
import { LuclinModelsSetting } from './LuclinModelsSetting'
import { MapPackSetting } from './MapPackSetting'
import type { PrefSection } from './PreferencesView'

export function gameSection(): PrefSection {
  return {
    id: 'game',
    label: 'Game',
    icon: <SportsEsportsIcon fontSize="small" />,
    items: [
      {
        id: 'eq-folder',
        label: 'EverQuest install folder',
        keywords: 'path directory logs eqlog character detect override install location',
        content: <EqFolderSetting />
      },
      {
        id: 'combined-logs',
        label: 'Combine character logs',
        keywords: 'merge combine join alias second name two logs log file eqlog character together missing drops quests aa',
        content: <CombinedLogsSetting />
      },
      {
        id: 'luclin-models',
        label: 'Luclin character models',
        keywords:
          'luclin models skins character player race races new old classic globalload globalload.txt patchme launcher launchpad play shortcut ogre iksar',
        content: <LuclinModelsSetting />
      },
      {
        id: 'map-pack',
        label: 'Map pack (Brewall)',
        keywords: 'map maps pack brewall eqmaps in game ingame map window download install update named mobs quest npcs zone lines labels',
        content: <MapPackSetting />
      }
    ]
  }
}

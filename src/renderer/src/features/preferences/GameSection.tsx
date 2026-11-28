// GameSection - Preferences -> Game: the EverQuest install folder, the Luclin character models and
// the in-game map labels.
// The descriptor lives here rather than in PreferencesView for the same reason the other sections'
// do: that file is at the 400-code-line factoring ceiling.

import SportsEsportsIcon from '@mui/icons-material/SportsEsports'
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
        id: 'luclin-models',
        label: 'Luclin character models',
        keywords:
          'luclin models skins character player race races new old classic globalload globalload.txt patchme launcher launchpad play shortcut ogre iksar',
        content: <LuclinModelsSetting />
      },
      {
        id: 'map-pack',
        label: 'In-game map labels',
        keywords:
          'map maps pack labels in game ingame named mobs quest npcs ground spawns layer _3 brewall eqmaps map window notable',
        content: <MapPackSetting />
      }
    ]
  }
}

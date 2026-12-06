import { Redirect, Slot, usePathname } from 'expo-router';
import { isGenesisPreviewBuild } from '@/features/season2/genesis/genesisContract';
import gameCatalog from '@/features/games/kingdom/platform/game-catalog.json';
import { shouldBlockGenesisGameRoute } from '@/features/games/kingdom/kingdomRoutePolicy';

const stationIds = gameCatalog.characters.map(character => character.stationId);

/** Restore Kingdom only; unrelated or future game routes remain blocked in Genesis MAIN. */
export default function KingdomGamesLayout() {
  const pathname = usePathname();
  if (isGenesisPreviewBuild() && shouldBlockGenesisGameRoute(pathname, stationIds)) return <Redirect href="/(tabs)/hub" />;
  return <Slot />;
}

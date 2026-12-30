import { Redirect, Slot, usePathname } from 'expo-router';
// Owner-approved retirement. Gallery and verified badge collection are not gameplay.
export default function KingdomGamesLayout() {
  const path = usePathname().replace(/\/+$/, '');
  if ((path === '/games' || path.startsWith('/games/')) &&
      path !== '/games/legacy' && path !== '/games/genesis-collection') {
    return <Redirect href="/(tabs)/hub" />;
  }
  return <Slot />;
}

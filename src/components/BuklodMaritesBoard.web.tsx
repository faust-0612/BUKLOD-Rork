/* BUKLOD_WEB_COMMUNITY_CONNECT_R3: standalone map retired */
import React from 'react';
import { View } from 'react-native';

import BuklodCommunityConnectHeaderWeb from '@/components/BuklodCommunityConnectHeader.web';

type Props = {
  locationScopeId?: string | null;
};

/*
 * Web-only Community Wall composition.
 *
 * Show Today's Best before the Messages/Connect search and profile bubbles.
 * Both scroll with the Wall header, leaving feed behavior unchanged.
 */
const BaseBuklodMaritesBoard = require('./BuklodMaritesBoard.tsx')
  .default as React.ComponentType<Props>;

export default function BuklodMaritesBoardWeb(props: Props) {
  return (
    <View>
      <BaseBuklodMaritesBoard {...props} />
      <BuklodCommunityConnectHeaderWeb />
    </View>
  );
}

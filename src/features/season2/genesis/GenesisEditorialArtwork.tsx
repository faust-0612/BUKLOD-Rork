import { Image, StyleSheet } from 'react-native';
import { isGenesisPreviewBuild } from './genesisContract';

const artwork = {
  reading: require('../../../../assets/season2/genesis/editorial/reading.webp'),
  community: require('../../../../assets/season2/genesis/editorial/community.webp'),
  wall: require('../../../../assets/season2/genesis/editorial/wall.webp'),
  notifications: require('../../../../assets/season2/genesis/editorial/notifications.webp'),
  milestone: require('../../../../assets/season2/genesis/editorial/milestone.webp'),
} as const;

type Props = { variant: keyof typeof artwork; size?: number };

export default function GenesisEditorialArtwork({ variant, size = 64 }: Props) {
  if (!isGenesisPreviewBuild()) return null;

  return (
    <Image
      source={artwork[variant]}
      resizeMode="contain"
      fadeDuration={0}
      accessible={false}
      importantForAccessibility="no"
      style={[styles.artwork, { width: size, height: size }]}
    />
  );
}

const styles = StyleSheet.create({
  artwork: { alignSelf: 'center' },
});

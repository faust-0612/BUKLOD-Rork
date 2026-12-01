import React from 'react';
import { View } from 'react-native';
import BuklodAdMobBanner from '@/components/BuklodAdMobBanner';
type Props = { placementId: 'learning_directory_banner' | 'abaka_directory_banner' | 'kl_chapter_directory_banner' | 'special_events_directory_banner' | 'academy_pathways_banner' };
/** Explicit directory inventory only. Never added to active forms, exams, chat, or admin operations. */
export default function BuklodDirectoryAd({ placementId }: Props) {
  return <View style={{width:'100%',paddingVertical:8}}><BuklodAdMobBanner placement="content" placementId={placementId} compact format="adaptive" requireViewport showLabel /></View>;
}

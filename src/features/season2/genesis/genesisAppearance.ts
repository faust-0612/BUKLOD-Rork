import type {BuklodThemeRoles} from '@/lib/buklodTheme';
import type {MessagesSpecificRoles} from '@/lib/messagesTheme';
/** Genesis First Light is an accessibility/display variant, never a second brand. */
export const GENESIS_APPEARANCE_KEY='buklod_genesis_appearance_v1';
export const GENESIS_APPEARANCE_OPTIONS=[
 {id:'nightPine',label:'Genesis Dark',description:'Original deep cosmos and radiant first light.',swatch:'#101E3C'},
 {id:'cloudWhite',label:'Genesis Light',description:'Pearl daylight cosmos, luminous planets and the same Genesis identity.',swatch:'#F6F5EF'},
] as const;
export function normalizeGenesisAppearance(value:unknown):'nightPine'|'cloudWhite' {
 return value==='cloudWhite'?'cloudWhite':'nightPine';
}
export const GENESIS_LIGHT_ROLES:BuklodThemeRoles=Object.freeze({
 canvas:'#F6F5EF',surface:'#FFFEFA',surfaceElevated:'#FFFFFF',surfaceMuted:'#E8EDF2',
 cardSurface:'#FFFEFA',headerSurface:'#F2F4F7',
 textPrimary:'#152740',textSecondary:'#354862',textMuted:'#516179',
 accent:'#16665F',accentSoft:'#DCEFEA',border:'#ABBBC9',
 inputSurface:'#E9EEF3',buttonPrimary:'#16665F',onAccent:'#FFFFFF',
 buttonSecondary:'#DCEFEA',unreadBadge:'#16665F',
 success:'#17653D',warning:'#785113',danger:'#A32D40',
 navBackground:'#FFFEFA',navActive:'#E3F0ED',navInactive:'#516179',navActiveIndicator:'#97661E',
 navIconActive:'#76501A',navIconInactive:'#516179',navLabelActive:'#76501A',navLabelInactive:'#516179',
 navBorder:'#ABBBC9',navShadow:'#B1BBCB',white:'#FFFFFF',
 overlay:'rgba(21,39,64,.48)',shadow:'#152740',
});
export const GENESIS_LIGHT_MESSAGE_ROLES:MessagesSpecificRoles=Object.freeze({
 bubbleSent:'#D7EEE8',bubbleReceived:'#FFFEFA',textOnAccent:'#FFFFFF',textOnSentBubble:'#152740',
 accentMuted:'#BFDCD6',composerSurface:'#F2F4F7',borderSubtle:'#ABBBC9',unreadBadgeText:'#FFFFFF',
 reactionSurface:'#E8EDF2',reactionStamp:'#DCEFEA',callControlSurface:'#DCEFEA',
 fabBg:'#16665F',fabText:'#FFFFFF',fabIconBackdrop:'rgba(255,255,255,.20)',
 filterPillActive:'#DCEFEA',filterPillActiveText:'#16665F',tabActive:'#DCEFEA',
 sentIndicator:'#16665F',deliveryFailed:'#A32D40',fileChipOwn:'#C6E5DB',fileChipOther:'#E8EDF2',
 noteSurface:'#FFFEFA',attachPopover:'#FFFFFF',pickerSheet:'#FFFFFF',pickerTabTrack:'#E8EDF2',pickerTabActive:'#DCEFEA',
});

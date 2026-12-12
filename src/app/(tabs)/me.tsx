import { launchResilientMediaLibrary } from '@/lib/buklodResilientMediaPicker';
import {canUserSelectTheme,canSelectGlobalAppearance} from '@/features/season2/genesis/seasonThemeAuthority';
import {isGenesisPreviewBuild} from '@/features/season2/genesis/genesisContract';
import {GenesisCosmosBackground} from '@/features/season2/genesis/GenesisVisuals';
import { buklodVisual } from '@/lib/buklodVisual';
/* PATCH_184F_R3_PROFILE_CLEANUP */
/* PATCH_179C_R1_PREMIUM_CURRENT_PROFILE */
import { useCallback as useProfileFocusCallback, useRef as useProfileScrollRef } from 'react';
import { useFocusEffect as useProfileFocusEffect } from 'expo-router';
import BuklodProfileMembershipNav from '@/components/BuklodProfileMembershipNav';
import BuklodProfilePostCards from '@/components/BuklodProfilePostCards';
import BuklodProfileTopTenRankings from '@/components/BuklodProfileTopTenRankings';
import BuklodProfileActivityCards from '@/components/BuklodProfileActivityCards';
import { BuklodSystemAnnouncementBoard } from '@/components/BuklodSystemAnnouncementBoard';
import BuklodPublicDailyMessageBar from '@/components/BuklodPublicDailyMessageBar';
import { shouldUseBuklodPublicDesktopShell } from '@/lib/buklodWebResponsivePolicy';
import BuklodFoundationWorkspaceNav from '@/components/BuklodFoundationWorkspaceNav';
import {
  BuklodTappableAvatar,
} from '@/components/BuklodTappableAvatar';
import {
  BuklodProfileGlassCard,
  BuklodProfileGlassRow,
} from '@/components/BuklodProfileGlassCard';
import {
  BuklodProfileCustomizeSheet,
} from '@/components/BuklodProfileCustomizeSheet';
import {
  ProfileMotionAvatar,
  ProfileMotionCover,
  ProfileMotionFadeUp,
  ProfilePressable,
} from '@/components/BuklodProfileMotion';
import BuklodProfileCharacterCard from '@/components/points/BuklodProfileCharacterCard';
import BuklodWeeklyPerformanceCard from '@/components/season2/BuklodWeeklyPerformanceCard';
import BuklodFirstViewAd from '@/components/BuklodFirstViewAd';
import BuklodNativeSponsoredCard from '@/components/BuklodNativeSponsoredCard';
import BuklodScreenBottomBanner from '@/components/BuklodScreenBottomBanner';
import BuklodReferralInviteCard from '@/components/BuklodReferralInviteCard';
import {
  resolveContrastPaint,
  withAlpha,
} from '@/lib/buklodContrast';
import {
  DEFAULT_PROFILE_LAYOUT,
  loadProfileLayout,
  saveProfileLayout,
  type ProfileSectionId,
  type ProfileSectionLayout,
} from '@/lib/buklodProfileLayout';
import { decode } from 'base64-arraybuffer';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Share } from 'react-native';
import { ensureImagePickerLibraryAccess } from '@/lib/buklodImagePickerAccess';
import {
  BUKLOD_HIT_SLOP,
  BUKLOD_HIT_SLOP_TIGHT,
} from '@/lib/buklodTouch';
import { reportBuklodDashboardScroll } from '@/lib/buklodDashboardScroll';
import React, { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { Button } from '@/components/UI';
import { AppRole, useAuth } from '@/providers/AuthProvider';
import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import { firstRouteParam } from '@/lib/buklodScopeRoute';
import { supabase } from '@/lib/supabase';
import { resolvePersonDisplayName } from '@/lib/buklodPersonDisplay';
import {
  loadMyProfileLocked,
  setMyProfileLocked,
} from '@/lib/buklodMemberProfile';
import { shareProfileUpdateOnCommunityWall } from '@/lib/buklodProfileCommunityShare';
import { publishBuklodLiveAvatar } from '@/lib/buklodAvatarLive';
import { updateSavedSuggestedLoginAvatar } from '@/lib/buklodSuggestedLoginStorage';
import { loadBuklodPointsDashboard } from '@/lib/buklodRewards';
import { useBuklodPresentation } from '@/hooks/useBuklodPresentation';
import { BuklodGlobalThemeSelectorModal } from '@/components/BuklodGlobalThemeSelector';
import {
  useBuklodTheme,
} from '@/providers/BuklodThemeProvider';
import {
  DEFAULT_DASHBOARD_THEME,
  type DashboardTheme,
} from '@/components/BuklodDashboardCustomizer';
import {
  loadProfileDashboardTheme,
  saveProfileDashboardTheme,
} from '@/lib/buklodDashboardTheme';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

type QuickActionItem = {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
};

function ProfileQuickActionsStrip({
  items,
  styles,
  theme,
}: {
  items: QuickActionItem[];
  styles: ReturnType<typeof createMeStyles>;
  theme: ReturnType<typeof useBuklodTheme>['theme'];
}) {
  // BUKLOD_NAV_V2_COMPACT_QUICK_ACTIONS: all options visible; no hidden horizontal strip.
  const { fontScale } = useWindowDimensions();
  const tileWidth = fontScale >= 1.6 ? '47%' : '31%';
  return (
    <View style={styles.quickRow}>
      {items.map((item, index) => (
        <ProfileMotionFadeUp
          key={item.key}
          delay={30 + index * 30}
          duration={190}
          fromY={6}
          fromOpacity={0.82}
          style={{ width: tileWidth, maxWidth: 180 }}
        >
          <ProfilePressable
            accessibilityRole="button"
            accessibilityLabel={item.label}
            testID={`profile-quick-${item.key}`}
            onPress={item.onPress}
            style={styles.quickAction}
          >
            <MaterialCommunityIcons name={item.icon} size={20} color={theme.accent} />
            <Text allowFontScaling style={styles.quickLabel}>{item.label}</Text>
          </ProfilePressable>
        </ProfileMotionFadeUp>
      ))}
    </View>
  );
}

function roleLabel(role: AppRole) {
  const labels: Record<AppRole, string> = {
    member: 'Member',
    leader: 'Leader',
    mentor: 'Mentor',
    pastor: 'Pastor',
    local_admin: 'Local Admin',
    system_admin: 'System Admin',
  };

  return labels[role];
}

function DrawerSection({
  title,
  subtitle,
  icon,
  open,
  onToggle,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: IconName;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const { theme } = useBuklodTheme();
  const local = useMemo(
    () =>
      StyleSheet.create({
        drawer: {
          marginBottom: 6,
          marginHorizontal: buklodVisual.space.screen,
          borderWidth: 1,
          borderColor: theme.border,
          borderRadius: 13,
          overflow: 'hidden',
          backgroundColor: withAlpha(theme.cardSurface, 0.78),
          shadowColor: theme.shadow,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.045,
          shadowRadius: 12,
          elevation: 2,
        },
        drawerHeader: {
          minHeight: 52,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 11,
          paddingVertical: 8,
          gap: 6,
          backgroundColor: theme.surface,
        },
        drawerIcon: {
          width: 32,
          height: 32,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.accentSoft,
          borderWidth: 1,
          borderColor: theme.border,
        },
        drawerTitle: {
          fontSize: 15.5,
          lineHeight: 18,
          fontWeight: '900',
          letterSpacing: -0.05,
          color: theme.textPrimary,
        },
        drawerSubtitle: {
          marginTop: 2,
          fontSize: 12,
          lineHeight: 18,
          color: theme.textMuted,
        },
        drawerBody: {
          borderTopWidth: 1,
          borderTopColor: theme.border,
          paddingHorizontal: 0,
          paddingTop: 5,
          paddingBottom: 7,
          backgroundColor: theme.surfaceElevated,
        },
      }),
    [theme]
  );

  return (
    <View style={local.drawer}>
      <ProfilePressable
        onPress={onToggle}
        style={({ pressed }) => [
          local.drawerHeader,
          pressed && { opacity: 0.78 },
        ]}
      >
        <View style={local.drawerIcon}>
          <MaterialCommunityIcons
            name={icon}
            size={18}
            color={theme.accent}
          />
        </View>

        <View style={{ flex: 1 }}>
          <Text style={local.drawerTitle}>{title}</Text>

          {!!subtitle && (
            <Text style={local.drawerSubtitle}>
              {subtitle}
            </Text>
          )}
        </View>

        <MaterialCommunityIcons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={theme.textMuted}
        />
      </ProfilePressable>

      {open && (
        <View style={local.drawerBody}>
          {children}
        </View>
      )}
    </View>
  );
}

function MenuRow({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
}) {
  const { theme } = useBuklodTheme();
  const local = useMemo(
    () =>
      StyleSheet.create({
        menuRow: {
          minHeight: 48,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 7,
          paddingVertical: 5,
          marginVertical: 2,
          borderRadius: 13,
          gap: 6,
          backgroundColor: theme.surface,
        },
        menuIcon: {
          width: 32,
          height: 32,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 10,
          backgroundColor: theme.accentSoft,
        },
        menuTitle: {
          fontSize: 14.5,
          lineHeight: 18,
          fontWeight: '900',
          letterSpacing: -0.03,
          color: theme.textPrimary,
        },
        menuSubtitle: {
          marginTop: 1,
          fontSize: 12.5,
          lineHeight: 18,
          color: theme.textMuted,
        },
      }),
    [theme]
  );

  return (
    <ProfilePressable
      onPress={onPress}
      style={({ pressed }) => [
        local.menuRow,
        pressed && { opacity: 0.72 },
      ]}
    >
      <View style={local.menuIcon}>
        <MaterialCommunityIcons
          name={icon}
          size={18}
          color={theme.accent}
        />
      </View>

      <View style={{ flex: 1 }}>
        <Text style={local.menuTitle}>{title}</Text>

        {!!subtitle && (
          <Text style={local.menuSubtitle}>
            {subtitle}
          </Text>
        )}
      </View>

      <MaterialCommunityIcons
        name="chevron-right"
        size={18}
        color={theme.textMuted}
      />
    </ProfilePressable>
  );
}

export default function MeScreen() {
  const [genesisFocused,setGenesisFocused]=useState(false);
  useProfileFocusEffect(useProfileFocusCallback(()=>{
    setGenesisFocused(true);
    return()=>setGenesisFocused(false);
  },[]));
  const { theme, shared } = useBuklodPresentation();
  const { width: profileWidth, fontScale: profileFontScale } = useWindowDimensions();
  const params =
    useLocalSearchParams<{
      returnScopeId?:
        | string
        | string[];
    }>();
  const {
    activeScope,
    scopes,
    selectScope,
  } = useBuklodScope();
  /* PATCH_174B_R2_PROFILE_FOCUS_STABILITY */
  const profileScrollRef =
    useProfileScrollRef(null as ScrollView | null);

  useProfileFocusEffect(
    useProfileFocusCallback(() => {
      const returnScopeId =
        firstRouteParam(
          params.returnScopeId
        );

      if (!returnScopeId) {
        return;
      }

      const publicScope =
        scopes.find(
          (scope) =>
            scope.scope_type ===
            'PUBLIC'
        );

      if (
        !publicScope ||
        activeScope?.scope_id ===
          publicScope.scope_id
      ) {
        return;
      }

      void (async () => {
        try {
          await selectScope(
            publicScope.scope_id
          );
        } catch (error) {
          console.warn(
            'BUKLOD profile public scope refresh:',
            error
          );
        }
      })();
    }, [
      params.returnScopeId,
      scopes,
      activeScope?.scope_id,
      selectScope,
    ])
  );

  const {
    profile,
    roles,
    hasRole,
    signOut,
    refreshProfile,
  } = useAuth();

  const [bsocAuthorized,setBsocAuthorized]=useState(false);
  useEffect(()=>{
    if(!profile?.id){setBsocAuthorized(false);return;}
    let live=true;
    // PostgREST query builders are PromiseLike, not native Promises.
    // Assimilate the thenable before handling a rejected permission read.
    void Promise.resolve(supabase.rpc('buklod_bsoc_can',{p_permission_key:'bsoc.support.read'}))
      .then(({data,error})=>{if(live)setBsocAuthorized(!error&&data===true);})
      .catch(()=>{if(live)setBsocAuthorized(false);});
    return ()=>{live=false;};
  },[profile?.id,roles]);

  const [
    personalDashboardTheme,
    setPersonalDashboardTheme,
  ] = useState<DashboardTheme>(
    DEFAULT_DASHBOARD_THEME
  );

  const [
    profileLayout,
    setProfileLayout,
  ] = useState<ProfileSectionLayout[]>(
    DEFAULT_PROFILE_LAYOUT
  );

  const [customizeOpen, setCustomizeOpen] =
    useState(false);

  const [profileMenuOpen, setProfileMenuOpen] =
    useState(false);

  const [profileLocked, setProfileLockedState] =
    useState(false);
  const [profileNote,setProfileNote] = useState('');
  const profileNoteOwnerRef = useProfileScrollRef<string | null>(null);

  useEffect(() => {
    profileNoteOwnerRef.current = null;
    setProfileNote('');
  }, [profile?.id]);

  const [profileLockBusy, setProfileLockBusy] =
    useState(false);

  const [themeOpen, setThemeOpen] =
    useState(false);

  useProfileFocusEffect(useProfileFocusCallback(()=>{
    let active=true;
    if(profile?.id){
      void (async()=>{
        try {
          const {data,error}=await (supabase as any).from('buklod_profile_status')
            .select('quick_note').eq('user_id',profile.id).maybeSingle();
          if(active&&!error){
            profileNoteOwnerRef.current=profile.id;
            setProfileNote(String(data?.quick_note??'').trim().slice(0,160));
          }
        } catch { /* Unknown/offline/private: do not invent note. */ }
      })();
    }
    return ()=>{active=false;};
  },[profile?.id]));


  const [lifetimePoints, setLifetimePoints] =
    useState(0);

  useEffect(() => {
    let mounted = true;

    const loadPoints = async () => {
      try {
        const dashboard = await loadBuklodPointsDashboard();
        if (!mounted || !dashboard) return;
        setLifetimePoints(
          dashboard.lifetime_points ?? dashboard.total_points,
        );
      } catch {
        if (!mounted) return;
      }
    };

    void loadPoints();

    return () => {
      mounted = false;
    };
  }, [profile?.id]);

  useEffect(() => {
    let mounted = true;

    if (!profile?.id) {
      setProfileLockedState(false);
      return () => {
        mounted = false;
      };
    }

    void loadMyProfileLocked()
      .then((locked) => {
        if (mounted) {
          setProfileLockedState(locked);
        }
      })
      .catch(() => {
        if (mounted) {
          setProfileLockedState(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [profile?.id]);

  const toggleProfileLock = async (next: boolean) => {
    setProfileLockBusy(true);

    try {
      await setMyProfileLocked(next);
      setProfileLockedState(next);
    } catch (error: unknown) {
      Alert.alert(
        'Profile Privacy',
        error instanceof Error
          ? error.message
          : 'Could not update profile privacy.',
      );
    } finally {
      setProfileLockBusy(false);
    }
  };

  useEffect(
    () => {
      let mounted = true;

      if (!profile?.id) {
        setPersonalDashboardTheme(
          DEFAULT_DASHBOARD_THEME
        );
        setProfileLayout(DEFAULT_PROFILE_LAYOUT);

        return () => {
          mounted = false;
        };
      }

      void loadProfileDashboardTheme(
        profile.id
      )
        .then(nextTheme => {
          if (mounted) {
            setPersonalDashboardTheme(
              nextTheme
            );
          }
        })
        .catch(error => {
          console.warn(
            'Profile theme load failed:',
            error
          );
        });

      void loadProfileLayout(profile.id)
        .then(nextLayout => {
          if (mounted) {
            setProfileLayout(nextLayout);
          }
        })
        .catch(() => undefined);

      return () => {
        mounted = false;
      };
    },
    [profile?.id]
  );

  const savePersonalDashboardTheme =
    async (
      nextTheme: DashboardTheme
    ) => {
      if (!profile?.id) return;

      try {
        await saveProfileDashboardTheme(
          profile.id,
          nextTheme
        );

        setPersonalDashboardTheme(
          nextTheme
        );
      } catch (error: any) {
        Alert.alert(
          'Profile Theme',
          error?.message ||
            'Could not save your profile theme.'
        );

        throw error;
      }
    };

  const applyProfileLayout = (
    next: ProfileSectionLayout[]
  ) => {
    setProfileLayout(next);
    if (profile?.id) {
      void saveProfileLayout(profile.id, next);
    }
  };

  /* PATCH_169D_ACTIVE_MZB_PROFILE_GATE */

  /* PATCH_160_EDITABLE_AVATAR */
  const [
    avatarBusy,
    setAvatarBusy,
  ] =
    useState(false);

  const changeProfilePhoto =
    async () => {

      if (
        !profile?.id ||
        avatarBusy
      ) {
        return;
      }

      try {
        setAvatarBusy(
          true
        );

        const permissionGranted =
          await ensureImagePickerLibraryAccess(
            ImagePicker.requestMediaLibraryPermissionsAsync
          );

        if (
          !permissionGranted
        ) {
          Alert.alert(
            'Profile Photo',
            'Please allow photo access to change your profile picture.'
          );

          return;
        }


        const result =
          await launchResilientMediaLibrary(
              {
                mediaTypes:
                  [
                    'images',
                  ] as any,

                allowsEditing:
                  true,

                aspect:
                  [1, 1],

                quality:
                  0.82,
              }
            );


        if (
          result.canceled ||
          !result.assets?.[0]
        ) {
          return;
        }


        const prepared =
          await ImageManipulator
            .manipulateAsync(
              result.assets[0]
                .uri,

              [
                {
                  resize: {
                    width:
                      900,
                  },
                },
              ],

              {
                compress:
                  0.8,

                format:
                  ImageManipulator
                    .SaveFormat
                    .JPEG,

                base64:
                  true,
              }
            );


        if (
          !prepared.base64
        ) {
          throw new Error(
            'Could not prepare profile photo.'
          );
        }


        const objectPath =
          `${profile.id}/avatar.jpg`;


        const {
          error:
            uploadError,
        } =
          await supabase
            .storage
            .from(
              'profile-avatars'
            )
            .upload(
              objectPath,

              decode(
                prepared.base64
              ),

              {
                contentType:
                  'image/jpeg',

                upsert:
                  true,

                cacheControl:
                  '3600',
              }
            );


        if (
          uploadError
        ) {
          throw uploadError;
        }


        const {
          data:
            publicData,
        } =
          supabase
            .storage
            .from(
              'profile-avatars'
            )
            .getPublicUrl(
              objectPath
            );


        const avatarUrl =
          `${publicData.publicUrl}?v=${Date.now()}`;


        const {
          error:
            updateError,
        } =
          await supabase
            .from(
              'profiles'
            )
            .update({
              avatar_url:
                avatarUrl,
            })
            .eq(
              'id',
              profile.id
            );


        if (
          updateError
        ) {
          throw updateError;
        }


        // The database has confirmed the new URL. Update all mounted
        // ProfileAvatar views now; Community sharing is a separate optional step.
        publishBuklodLiveAvatar({ userId: profile.id, url: avatarUrl });
        // Update only this account's Suggested Login photo on this device.
        // Never touch another account's card or any stored password.
        await updateSavedSuggestedLoginAvatar(profile.id, avatarUrl).catch(error => {
          console.warn('Could not cache updated Suggested Login avatar:', error);
        });
        await refreshProfile();

        try {
          await shareProfileUpdateOnCommunityWall({
            userId: profile.id,
            kind: 'photo',
            base64: prepared.base64,
          });
        } catch (shareError: any) {
          console.warn(
            'Profile photo community post:',
            shareError?.message || shareError
          );
        }

        Alert.alert(
          'Profile Photo',
          'Profile picture updated.'
        );
      }
      catch (error: any) {
        console.error(
          'Profile avatar:',
          error
        );

        Alert.alert(
          'Profile Photo',
          error?.message ||
          'Could not update profile picture.'
        );
      }
      finally {
        setAvatarBusy(
          false
        );
      }
    };


  const [
    profileBackgroundUrl,
    setProfileBackgroundUrl,
  ] = useState<string | null>(
    null
  );

  useEffect(() => {
    let active = true;

    const loadProfileBackground =
      async () => {
        if (!profile?.id) {
          if (active) {
            setProfileBackgroundUrl(
              null
            );
          }

          return;
        }

        const {
          data,
          error,
        } =
          await (supabase as any)
            .rpc(
              'get_my_profile_background_url'
            );

        if (!active) {
          return;
        }

        if (error) {
          console.warn(
            'Profile background load:',
            error
          );

          return;
        }

        setProfileBackgroundUrl(
          typeof data === 'string' &&
          data.trim()
            ? data
            : null
        );
      };

    void loadProfileBackground();

    return () => {
      active = false;
    };
  }, [profile?.id]);

  const changeProfileBackground =
    async () => {
      if (!profile?.id) {
        return;
      }

      try {
        const permissionGranted =
          await ensureImagePickerLibraryAccess(
            ImagePicker.requestMediaLibraryPermissionsAsync
          );

        if (
          !permissionGranted
        ) {
          Alert.alert(
            'Photo Permission',
            'Please allow photo access to change your profile background.'
          );

          return;
        }

        const picked =
          await launchResilientMediaLibrary({
              mediaTypes:
                ['images'],
              allowsEditing:
                true,
              aspect:
                [16, 9],
              quality:
                0.9,
            });

        if (
          picked.canceled ||
          !picked.assets?.length
        ) {
          return;
        }

        const asset =
          picked.assets[0];

        const prepared =
          await ImageManipulator
            .manipulateAsync(
              asset.uri,
              [
                {
                  resize: {
                    width:
                      1400,
                  },
                },
              ],
              {
                compress:
                  0.8,

                format:
                  ImageManipulator
                    .SaveFormat
                    .JPEG,

                base64:
                  true,
              }
            );

        if (
          !prepared.base64
        ) {
          throw new Error(
            'Could not prepare profile background.'
          );
        }

        const objectPath =
          `${profile.id}/cover.jpg`;

        const {
          error:
            uploadError,
        } =
          await supabase
            .storage
            .from(
              'profile-avatars'
            )
            .upload(
              objectPath,

              decode(
                prepared.base64
              ),

              {
                contentType:
                  'image/jpeg',

                upsert:
                  true,

                cacheControl:
                  '3600',
              }
            );

        if (
          uploadError
        ) {
          throw uploadError;
        }

        const {
          data:
            publicData,
        } =
          supabase
            .storage
            .from(
              'profile-avatars'
            )
            .getPublicUrl(
              objectPath
            );

        const backgroundUrl =
          `${publicData.publicUrl}?v=${Date.now()}`;

        const {
          error:
            updateError,
        } =
          await (supabase as any)
            .rpc(
              'set_my_profile_background_url',
              {
                p_url:
                  backgroundUrl,
              }
            );

        if (
          updateError
        ) {
          throw updateError;
        }
        setProfileBackgroundUrl(
          backgroundUrl
        );

        await refreshProfile();

        try {
          await shareProfileUpdateOnCommunityWall({
            userId: profile.id,
            kind: 'background',
            base64: prepared.base64,
          });
        } catch (shareError: any) {
          console.warn(
            'Profile background community post:',
            shareError?.message || shareError
          );
        }

        Alert.alert(
          'Profile Background',
          'Profile background updated.'
        );
      }
      catch (error: any) {
        console.error(
          'Profile background:',
          error
        );

        Alert.alert(
          'Profile Background',
          error?.message ||
          'Could not update profile background.'
        );
      }
    };


  const [circleRank, setCircleRank] = useState<string | null>(null);
  const [rankPositions,setRankPositions] = useState<{overall:number|null;monthly:number|null}|null>(null);
  const rankOwnerRef = useProfileScrollRef<string | null>(null);
  const rankFetchedRef = useProfileScrollRef<{ owner: string; at: number }>({owner:'',at:0});
  useEffect(() => {
    rankOwnerRef.current = null;
    rankFetchedRef.current = {owner:'',at:0};
    setRankPositions(null);
  }, [profile?.id]);
  // Reload canonical server Points standings whenever Profile becomes active.
  // A mounted tab is not necessarily a fresh tab: account changes, Points
  // claims and returning from a post can otherwise show the previous rank.
  useProfileFocusEffect(
    useProfileFocusCallback(() => {
      let active = true;
      if (profile?.id) {
        const last = rankFetchedRef.current;
        // Rapid tab switching should reuse the warm rank. Point changes
        // revalidate on the next eligible focus without blanking the label.
        if (last.owner === profile.id && Date.now() - last.at < 5_000) {
          return;
        }
        void loadBuklodPointsDashboard()
          .then(value => {
            if (active) {
              rankOwnerRef.current = profile.id;
              rankFetchedRef.current = {owner:profile.id,at:Date.now()};
              setRankPositions(value ? {
                overall: value.all_time_rank,
                monthly: value.monthly_rank,
              } : null);
            }
          })
          .catch(() => {
            // Keep the last authorized rank through a temporary outage.
          });
      }
      return () => { active = false; };
    }, [profile?.id])
  );

  useEffect(() => {
    let active = true;

    const loadCircleRank = async () => {
      if (!profile?.id) {
        if (active) setCircleRank(null);
        return;
      }

      const { data, error } = await (supabase as any).rpc(
        'get_member_circle_ranks_v1',
        {
          p_user_ids: [profile.id],
        }
      );

      if (!active) return;

      if (error) {
        setCircleRank(null);
        return;
      }

      const row =
        Array.isArray(data) && data.length
          ? data[0]
          : null;

      const rankName =
        typeof row?.rank_name === 'string'
          ? row.rank_name.trim()
          : '';

      setCircleRank(rankName || null);
    };

    void loadCircleRank();

    return () => {
      active = false;
    };
  }, [profile?.id]);


  const [openSection, setOpenSection] = useState<
    'buklod' | 'organizations' | 'ministry' | 'admin' | 'account' | null
  >(null);

  /* PATCH_166L_MY_BUKLOD_DEEPLINK */
  const myBuklodParams =
    useLocalSearchParams<{
      section?: string;
    }>();

  useEffect(() => {
    if (
      String(
        myBuklodParams.section ?? ''
      ).toLowerCase() === 'buklod'
    ) {
      setOpenSection('account');
    }
  }, [myBuklodParams.section]);

  const isSystemAdmin = hasRole('system_admin');
  // Public profile identity is server-protected; all real privileges still use roles.
  const isBuklodOfficial = isSystemAdmin && String(profile?.full_name ?? '').trim().toUpperCase() === 'BUKLOD';

  const toggle = (
    section: 'buklod' | 'organizations' | 'ministry' | 'admin' | 'account'
  ) => {
    setOpenSection((current) =>
      current === section ? null : section
    );
  };

  const fallbackPortrait = isBuklodOfficial
    ? require('../../../assets/release/buklod-main-canonical.png')
    : isSystemAdmin
    ? require('../../../assets/branding/admin-profile.jpg')
    : require('../../../assets/release/buklod-generic-photo.jpg');

  const coverUrl =
    profileBackgroundUrl ||
    (profile as any)?.profile_background_url ||
    null;

  const hasPersonalCanvas =
    !!personalDashboardTheme.backgroundImage ||
    (
      !!personalDashboardTheme.backgroundColor &&
      personalDashboardTheme.backgroundColor !==
        DEFAULT_DASHBOARD_THEME.backgroundColor
    );

  const hasCoverImage = !!(
    coverUrl ||
    personalDashboardTheme.backgroundImage
  );

  const identityPaint = resolveContrastPaint(
    hasPersonalCanvas
      ? personalDashboardTheme.backgroundColor
      : theme.canvas,
    hasCoverImage,
    theme
  );

  // Identity text always sits on an opaque themed surface, never directly on the cover.
  const identityShadow = {
    color: theme.textPrimary,
    textShadowColor: 'transparent',
    textShadowOffset: { width: 0, height: 0 } as const,
    textShadowRadius: 0,
  };

  const highlightAccent =
    !canUserSelectTheme() ? theme.accent :
    personalDashboardTheme.accentColor &&
    personalDashboardTheme.accentColor !==
      DEFAULT_DASHBOARD_THEME.accentColor
      ? personalDashboardTheme.accentColor
      : theme.accent;

  // Member is the implicit baseline role, not a profile credential badge.
  const visibleRoles = (roles ?? []).filter(role => !!role && role !== 'member');
  const username = String(profile?.username ?? '').trim();
  const shareMyProfile=async()=>{
    if(!profile?.id || profileLocked){
      Alert.alert('Profile privacy','Your profile is locked or unavailable. Sharing is disabled.');
      return;
    }
    const displayName=resolvePersonDisplayName(profile,profile.id);
    const message=username?displayName+'\n@'+username:displayName;
    try{await Share.share({message:'BUKLOD member profile\n'+message});}
    catch{Alert.alert('Share profile','Unable to open the share menu.');}
  };


  const sectionVisible = (
    id: ProfileSectionId
  ) =>
    profileLayout.find((row) => row.id === id)?.visible !==
    false;

  const orderedSections = profileLayout.filter(
    (row) => row.visible
  );

  const styles = useMemo(
    () => createMeStyles(theme),
    [theme]
  );

  /* PATCH_ORG_PROFILE_QUICK_CARD_R24 */
  const openUserOrganization = () => {
    router.push('/organizations' as any);
  };

  const highlightsSection =
    !isBuklodOfficial && sectionVisible('highlights') && !!circleRank ? (
      <ProfileMotionFadeUp delay={40}>
        <View style={styles.sectionPad}>
          <Text style={styles.eyebrow}>
            PERSONAL HIGHLIGHTS
          </Text>
          <BuklodProfileGlassCard>
            <BuklodProfileGlassRow
              icon="star-circle-outline"
              title={circleRank}
              subtitle="View 40-level Circle Rank progression"
              onPress={() => router.push('/points/progression' as any)}
            />
          </BuklodProfileGlassCard>
        </View>
      </ProfileMotionFadeUp>
    ) : null;

  /* Always visible on Profile — not tied to customizable Highlights layout. */
  const referralSection = isBuklodOfficial ? null : (
    <ProfileMotionFadeUp delay={60}>
      <View style={styles.sectionPad}>
        <Text style={styles.eyebrow}>SHARE BUKLOD</Text>
        <BuklodReferralInviteCard username={username || null} />
      </View>
    </ProfileMotionFadeUp>
  );

  const quickActionItems = useMemo<QuickActionItem[]>(
    () => [
      { key: 'my-journey', icon: 'book-open-page-variant', label: 'My Journey', onPress: () => router.push('/profile/my-journey' as any) },
      ...(isBuklodOfficial ? [{
        key: 'official-console',
        icon: 'check-decagram' as const,
        label: 'Official Console',
        onPress: () => router.push('/admin/buklod-official' as any),
      }] : []),
      {
        key: 'support',
        icon: 'lifebuoy',
        label: 'Live Support',
        onPress: () => router.push('/support/live' as any),
      },
      {
        key: 'attendance-qr',
        icon: 'qrcode',
        label: 'Attendance QR',
        onPress: () => router.push('/profile/attendance-qr' as any),
      },
      {
        key: 'organization',
        icon: 'domain',
        label: 'Organization',
        onPress: () => openUserOrganization(),
      },
      ...(canSelectGlobalAppearance() ? [{
        key: 'theme',
        icon: 'palette-outline' as const,
        label: isGenesisPreviewBuild()?'Appearance':'Theme',
        onPress: () => setThemeOpen(true),
      }] : []),
      {
        key: 'advertise',
        icon: 'bullhorn-outline',
        label: 'Advertise',
        onPress: () => router.push('/advertise' as any),
      },
    ],
    [scopes, selectScope, isBuklodOfficial]
  );

  const quickActionsSection =
    sectionVisible('quickActions') ? (
      <View style={styles.sectionPad}>
        <ProfileMotionFadeUp
          delay={0}
          duration={240}
          fromY={10}
          fromOpacity={0.78}
        >
          <Text style={styles.eyebrow}>
            QUICK ACTIONS
          </Text>
        </ProfileMotionFadeUp>
        <ProfileQuickActionsStrip
          items={quickActionItems}
          styles={styles}
          theme={theme}
        />
      </View>
    ) : null;

  const communitiesSection =
    sectionVisible('communities') ? (
      <BuklodProfileMembershipNav />
    ) : null;

  const focusAppsSection =
    sectionVisible('focusApps') ? (
      <BuklodFoundationWorkspaceNav />
    ) : null;

  const myBuklodSection =
    sectionVisible('myBuklod') ? (
      <ProfileMotionFadeUp delay={120} duration={240} fromY={10} fromOpacity={0.78}>
        <DrawerSection
          title="My BUKLOD"
          icon="lock-outline"
          open={openSection === 'account'}
          onToggle={() => toggle('account')}
        >
          

          

          <View
            style={{
              minHeight: 54,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 7,
              paddingVertical: 7,
              marginVertical: 2,
              borderRadius: 13,
              gap: 6,
              backgroundColor: theme.surface,
            }}
          >
            <View
              style={{
                width: 32,
                height: 32,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 10,
                backgroundColor: theme.accentSoft,
              }}
            >
              <MaterialCommunityIcons
                name="lock-outline"
                size={18}
                color={theme.accent}
              />
            </View>

            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontSize: 14.5,
                  lineHeight: 18,
                  fontWeight: '900',
                  color: theme.textPrimary,
                }}
              >
                Lock Profile
              </Text>
              <Text
                style={{
                  marginTop: 1,
                  fontSize: 12.5,
                  lineHeight: 18,
                  color: theme.textMuted,
                }}
              >
                Hide your profile details from other members
              </Text>
            </View>

            <Switch
              value={profileLocked}
              disabled={profileLockBusy}
              onValueChange={(next) => {
                void toggleProfileLock(next);
              }}
              trackColor={{
                false: theme.border,
                true: theme.accent,
              }}
            />
          </View>

          

          

           

          

          

          

          <MenuRow
            icon="shield-alert-outline"
            title="Community Safety"
            subtitle="Report unsafe content or behavior"
            onPress={() => router.push('/moderation/report' as any)}
          />

          

          

          {bsocAuthorized && (
            <MenuRow
              icon="headset"
              title="BSOC Support Operations"
              subtitle="Authorized personnel · live inbox · notifications · GPT diagnostics"
              onPress={() => router.push('/admin/bsoc-support' as any)}
            />
          )}

          {isSystemAdmin && (
            <MenuRow
              icon="crown-outline"
              title="Subscription Admin"
              onPress={() =>
                router.push(
                  '/system/paid-features' as any
                )
              }
            />
          )}

          {isSystemAdmin && (
            <>
              {isBuklodOfficial && (
                <MenuRow
                  icon="check-decagram"
                  title="BUKLOD Official Console"
                  subtitle="Announcements, community interaction, recognition and support"
                  onPress={() => router.push('/admin/buklod-official' as any)}
                />
              )}
              <MenuRow
                icon="book-open-page-variant"
                title="Kabihasnang Ligaw"
                subtitle="Aprubahan, iskedyul, at i-pause ang kuwento"
                onPress={() =>
                  router.push('/admin/kabihasnang-ligaw' as any)
                }
              />
              <MenuRow
                icon="lock-reset"
                title="Account Recovery Requests"
                onPress={() =>
                  router.push(
                    '/admin/account-recovery' as any
                  )
                }
              />
              <MenuRow
                icon="shield-crown-outline"
                title="Open BUKLOD Admin"
                onPress={() => router.push('/admin')}
              />
            </>
          )}

          <View style={styles.signOutWrap}>
            <Button
              title="SIGN OUT"
              outline
              onPress={signOut}
            />
          </View>
        </DrawerSection>
      </ProfileMotionFadeUp>
    ) : null;

  const sectionMap: Record<
    ProfileSectionId,
    ReactNode
  > = {
    highlights: highlightsSection,
    quickActions: quickActionsSection,
    communities: communitiesSection,
    focusApps: focusAppsSection,
    myBuklod: myBuklodSection,
  };

  return (
    <ScrollView
      ref={profileScrollRef}
      onScroll={event => reportBuklodDashboardScroll('profile', event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={64}
      style={[
        shared.screen,
        {
          backgroundColor: canUserSelectTheme() && hasPersonalCanvas
            ? personalDashboardTheme.backgroundColor
            : theme.canvas,
        },
      ]}
      contentContainerStyle={[
        shared.content,
        styles.content,
      ]}
      showsVerticalScrollIndicator={false}
      directionalLockEnabled
    >
      {isGenesisPreviewBuild() ? <GenesisCosmosBackground active={genesisFocused} livingProfile/> : null}
      {canUserSelectTheme() && !!personalDashboardTheme.backgroundImage && (
        <View
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        >
          <Image
            source={{
              uri:
                personalDashboardTheme.backgroundImage,
            }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
          />
        </View>
      )}

      <View
        style={[
          styles.profileCard,
          {
            backgroundColor: isGenesisPreviewBuild() ? withAlpha(theme.cardSurface,0.82) : theme.cardSurface,
            paddingTop: coverUrl ? 195 : 56,
            borderColor: withAlpha(theme.border, 0.7),
          },
        ]}
      >
        {!!coverUrl && (
          <ProfileMotionCover
            active
            style={styles.profileCardCover}
          >
            <Image
              source={{ uri: coverUrl }}
              resizeMode="cover"
              style={styles.profileCardBackground}
            />
            <View style={styles.profileCardWash} />
          </ProfileMotionCover>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile options"
          onPress={() => setProfileMenuOpen(true)}
          hitSlop={BUKLOD_HIT_SLOP}
          style={[
            styles.profileMenuBtn,
            {
              backgroundColor: withAlpha(
                theme.surface,
                hasCoverImage ? 0.82 : 0.9
              ),
              borderColor: withAlpha(
                theme.border,
                0.75
              ),
            },
          ]}
        >
          <MaterialCommunityIcons
            name="dots-vertical"
            size={22}
            color={theme.accent}
          />
        </Pressable>

        <View style={[styles.identityRow, {
          // The cover remains visible behind the identity strip on both palettes.
          backgroundColor: withAlpha(theme.cardSurface, coverUrl ? 0.86 : 0.94),
          borderColor: withAlpha(theme.border, coverUrl ? 0.55 : 0.8),
        }]}>
        <ProfileMotionAvatar>
          <View
            style={[
              styles.avatarRing,
              {
                borderColor: withAlpha(
                  identityPaint.edgeColor,
                  0.72
                ),
                backgroundColor: withAlpha(
                  theme.surface,
                  0.88
                ),
              },
            ]}
          >
            <BuklodTappableAvatar
              userId={profile?.id}
              uri={profile?.avatar_url}
              name={profile?.full_name}
              size={buklodVisual.size.avatar}
              animateRankFrame={genesisFocused&&!isBuklodOfficial}
              fallbackSource={fallbackPortrait}
              enableLongPressSheet={false}
              onPress={() => {
                if (!avatarBusy) {
                  void changeProfilePhoto();
                }
              }}
            />
            <View
              pointerEvents="box-none"
              style={styles.avatarEditBadge}
            >
              <Pressable
                onPress={() => {
                  if (!avatarBusy) {
                    void changeProfilePhoto();
                  }
                }}
                style={styles.avatarEditHit}
              >
                <MaterialCommunityIcons
                  name={
                    avatarBusy
                      ? 'progress-clock'
                      : 'camera-outline'
                  }
                  size={17}
                  color={theme.onAccent}
                />
              </Pressable>
            </View>
          </View>
        </ProfileMotionAvatar>
          <View style={styles.identityCopy}>
            <ProfileMotionFadeUp delay={50} duration={230} fromY={8} fromOpacity={0}>
              <Text
                testID="profile-primary-display-name"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.66}
                style={[styles.name, identityShadow]}
              >
                {resolvePersonDisplayName(profile, profile?.id)}
              </Text>
            </ProfileMotionFadeUp>

            <ProfileMotionFadeUp delay={80}>
              <View style={styles.rankIdentityLine}>
                <MaterialCommunityIcons name="medal-outline" size={16} color={theme.accent} />
                <Text
                  testID="profile-identity-rank"
                  allowFontScaling
                  numberOfLines={1}
                  style={styles.rankIdentityText}
                >
                  {circleRank
                    ? `Circle Rank: ${circleRank}`
                    : rankOwnerRef.current === profile?.id && rankPositions?.overall != null && rankPositions.overall > 0
                      ? `All-time Rank #${rankPositions.overall}`
                      : 'Rank not yet available'}
                </Text>
              </View>
            </ProfileMotionFadeUp>

            {!isBuklodOfficial && <BuklodWeeklyPerformanceCard userId={profile?.id} />}

            {avatarBusy && (
              <Text style={styles.avatarHint} accessibilityLiveRegion="polite">
                Uploading photo...
              </Text>
            )}
            {!!username && (
              <Text allowFontScaling numberOfLines={1} style={[styles.meta, identityShadow]}>
                @{username}
              </Text>
            )}
            {!!profileNote && profileNoteOwnerRef.current === profile?.id && (
              <Text allowFontScaling numberOfLines={2} style={styles.profileStatusText}>
                {profileNote}
              </Text>
            )}
          </View>
        </View>

        {visibleRoles.length > 0 && (
          <ProfileMotionFadeUp delay={140}>
            <View style={styles.rolesWrap}>
              {visibleRoles.map((role) => (
                <View
                  key={role}
                  style={[
                    styles.roleBadge,
                    {
                      backgroundColor: withAlpha(
                        theme.surface,
                        0.92
                      ),
                      borderColor: withAlpha(
                        highlightAccent,
                        0.35
                      ),
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.roleText,
                      { color: highlightAccent },
                    ]}
                  >
                    {isBuklodOfficial && role === 'system_admin' ? 'BUKLOD Official' : roleLabel(role)}
                  </Text>
                </View>
              ))}
            </View>
          </ProfileMotionFadeUp>
        )}
        <View style={styles.profilePrimaryActions}>
          {([
            ['Edit Profile', '/account/personal-information', 'pencil-outline'],
            ['My Note', '/profile/status', 'text-box-edit-outline'],
          ] as const).map(([label, path, icon]) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={() => router.push(path as any)}
              style={[styles.profilePrimaryAction, profileFontScale >= 1.45 && styles.profilePrimaryActionLargeText]}
            >
              <MaterialCommunityIcons name={icon} size={17} color={theme.accent} />
              <Text allowFontScaling adjustsFontSizeToFit minimumFontScale={0.75}
                numberOfLines={1} style={styles.profilePrimaryActionText}>{label}</Text>
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share my public profile information"
            onPress={() => { void shareMyProfile(); }}
            style={[styles.profilePrimaryAction, profileFontScale >= 1.45 && styles.profilePrimaryActionLargeText]}
          >
            <MaterialCommunityIcons name="share-variant-outline" size={17} color={theme.accent} />
            <Text allowFontScaling adjustsFontSizeToFit minimumFontScale={0.75}
              numberOfLines={1} style={styles.profilePrimaryActionText}>Share</Text>
          </Pressable>
        </View>
      </View>

      {/* Signed-in member rank is visible for regular and BUKLOD Official profiles. */}
      <View style={{marginHorizontal:buklodVisual.space.screen,padding:10,borderRadius:13,borderWidth:1,borderColor:theme.border,backgroundColor:isGenesisPreviewBuild()?withAlpha(theme.cardSurface,0.82):theme.cardSurface,gap:6}}>
        <Text allowFontScaling style={{color:theme.textPrimary,fontSize:15,fontWeight:'900'}}>MY OVERALL & MONTHLY RANK</Text>
        <View style={{flexDirection:'row',gap:8}}>
          {([['ALL-TIME',rankPositions?.overall],['MONTHLY',rankPositions?.monthly]] as const).map(([label,position])=>(
            <Pressable key={label} accessibilityRole="button" onPress={()=>router.push('/points' as any)}
              style={{flex:1,backgroundColor:theme.accentSoft,minHeight:50,alignItems:'center',justifyContent:'center',padding:7,borderRadius:10}}>
              <Text allowFontScaling style={{color:theme.accent,fontSize:19,fontWeight:'900'}}>{position&&position>0?String(position):'—'}</Text>
              <Text allowFontScaling style={{fontSize:11,color:theme.textSecondary,fontWeight:'800'}}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Text allowFontScaling style={{color:theme.textMuted,fontSize:11}}>Points standings, not payout amounts. Monthly ranks follow the calendar month.</Text>
      </View>

      {/* First-view inventory follows identity and rank, not the entire settings list. */}
      <BuklodFirstViewAd placement="profile" placementId="profile_first_view" />

      {/* Daily message follows Profile scroll, never overlays the cover or status bar. */}
      {!(Platform.OS === 'web' && shouldUseBuklodPublicDesktopShell('/me', profileWidth)) ? (
        <View style={styles.sectionPad}>
          <BuklodPublicDailyMessageBar forceVisible embedded />
        </View>
      ) : null}

      {/* BUKLOD Official also owns real posts: show them before its admin bulletin. */}
      {isBuklodOfficial && !!profile?.id && <BuklodProfilePostCards userId={profile.id} />}
      {/* Preserve authored posts above the full Top 10 to avoid hiding them. */}
      {isBuklodOfficial && !!profile?.id && <BuklodProfileTopTenRankings userId={profile.id} />}
      <View style={styles.sectionPad}>
        <BuklodSystemAnnouncementBoard slot="profile" />
      </View>

      {!isBuklodOfficial && (
        <BuklodProfileCharacterCard
          lifetimePoints={lifetimePoints}
          rankName={circleRank}
        />
      )}


      {!isBuklodOfficial && !!profile?.id && <BuklodProfilePostCards userId={profile.id} />}
      {!isBuklodOfficial && !!profile?.id && <BuklodProfileActivityCards userId={profile.id} />}
      {/* Members keep personal posts and activity visible before the full Top 10. */}
      {!isBuklodOfficial && !!profile?.id && <BuklodProfileTopTenRankings userId={profile.id} />}
      {referralSection}
      {/* Required sponsored inventory: follows genuine member data, never overlays identity. */}
      <BuklodNativeSponsoredCard surface="profile" slotId="profile_mid_native" />
      {orderedSections.map(row => <View key={row.id}>{sectionMap[row.id]}</View>)}
 
      <BuklodScreenBottomBanner placement="profile" variant="large" />
      <Text
        style={[
          styles.footer,
          { color: theme.textMuted },
        ]}
      >
        Samahang Binuklod ng Pag-ibig
      </Text>

      <BuklodGlobalThemeSelectorModal
        visible={themeOpen}
        onClose={() => setThemeOpen(false)}
      />

      <Modal
        visible={profileMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() =>
          setProfileMenuOpen(false)
        }
      >
        <Pressable
          style={styles.profileMenuBackdrop}
          onPress={() =>
            setProfileMenuOpen(false)
          }
        >
          <View
            style={[
              styles.profileMenuSheet,
              {
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.border,
              },
            ]}
          >
            <Pressable
              style={styles.profileMenuItem}
              onPress={() => {
                setProfileMenuOpen(false);
                void changeProfileBackground();
              }}
            >
              <MaterialCommunityIcons
                name="image-outline"
                size={22}
                color={theme.accent}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.profileMenuTitle,
                    { color: theme.textPrimary },
                  ]}
                >
                  Edit Profile Background
                </Text>
                <Text
                  style={[
                    styles.profileMenuSubtitle,
                    { color: theme.textMuted },
                  ]}
                >
                  Change your profile cover photo
                </Text>
              </View>
            </Pressable>

            <Pressable
              style={styles.profileMenuItem}
              onPress={() => {
                setProfileMenuOpen(false);
                setCustomizeOpen(true);
              }}
            >
              <MaterialCommunityIcons
                name="palette-outline"
                size={22}
                color={theme.accent}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.profileMenuTitle,
                    { color: theme.textPrimary },
                  ]}
                >
                  Customize Profile
                </Text>
                <Text
                  style={[
                    styles.profileMenuSubtitle,
                    { color: theme.textMuted },
                  ]}
                >
                  Sections, accent, and layout
                </Text>
              </View>
            </Pressable>

          </View>
        </Pressable>
      </Modal>

      <BuklodProfileCustomizeSheet
        visible={customizeOpen}
        layout={profileLayout}
        dashboardTheme={personalDashboardTheme}
        onClose={() => setCustomizeOpen(false)}
        onChangeLayout={applyProfileLayout}
        onChangeDashboardTheme={(next) => {
          setPersonalDashboardTheme(next);
          void savePersonalDashboardTheme(next);
        }}
        onEditCover={() =>
          void changeProfileBackground()
        }
      />
    </ScrollView>
  );
}

function createMeStyles(
  theme: ReturnType<typeof useBuklodTheme>['theme']
) {
  return StyleSheet.create({
    content: {
      paddingTop: 8,
      paddingBottom: 16,
      paddingHorizontal: 0,
      marginHorizontal: 0,
      gap: 8,
    },
    sectionPad: {
      paddingHorizontal: buklodVisual.space.screen,
    },
    eyebrow: {
      marginBottom: 4,
      marginLeft: 4,
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.8,
      color: theme.textMuted,
    },
    quickRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'stretch',
      gap: 6,
      paddingRight: 4,
    },
    quickAction: {
      width: '100%',
      minWidth: 0,
      minHeight: 52,
      paddingHorizontal: 7,
      paddingVertical: 8,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      borderWidth: 1,
      borderColor: withAlpha(theme.border, 0.88),
      borderRadius: 14,
      backgroundColor: withAlpha(theme.cardSurface, 0.72),
    },
    quickLabel: {
      fontSize: 13,
      lineHeight: 17,
      fontWeight: '800',
      textAlign: 'center',
      color: theme.textPrimary,
    },
    identityRow: { flexDirection: 'row', alignItems: 'center', gap: 10,
      marginTop: -10, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 9, paddingVertical: 8, zIndex: 2 },
    identityCopy: { flex: 1, minWidth: 0, justifyContent: 'center' },
    rankIdentityLine: { marginTop: 3, flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
    rankIdentityText: { flexShrink: 1, color: theme.textPrimary, fontSize: 12, lineHeight: 17, fontWeight: '800' },
    profileStatusText: { marginTop: 3, color: theme.textSecondary, fontSize: 12.5, lineHeight: 17 },
    profilePrimaryActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
    profilePrimaryAction: { flexGrow: 1, flexShrink: 1, flexBasis: '28%', minWidth: 0, minHeight: 44,
      flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: 6, borderRadius: 11, backgroundColor: theme.accentSoft },
    profilePrimaryActionLargeText: { flexBasis: '46%' },
    profilePrimaryActionText: { color: theme.textPrimary, fontSize: 12.5, fontWeight: '800' },
    profileCard: {
      minHeight: 70,
      position: 'relative',
      alignItems: 'stretch',
      paddingTop: 56,
      paddingBottom: 8,
      paddingHorizontal: 12,
      marginBottom: 0,
      marginHorizontal: buklodVisual.space.screen,
      borderRadius: buklodVisual.radius.card,
      overflow: 'hidden',
      borderWidth: 1,
    },
    profileCardCover: {
      position: 'absolute', top: 0, left: 0, right: 0,
      height: 256, overflow: 'hidden',
    },
    profileCardBackground: {
      ...StyleSheet.absoluteFill,
    },
    profileCardWash: {
      ...StyleSheet.absoluteFill,
      backgroundColor: 'rgba(0,0,0,0.08)',
    },
    profileMenuBtn: {
      position: 'absolute',
      top: 10,
      right: 10,
      zIndex: 4,
      width: 42,
      height: 42,
      borderRadius: 21,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    profileMenuBackdrop: {
      flex: 1,
      justifyContent: 'flex-start',
      alignItems: 'flex-end',
      paddingTop: 118,
      paddingRight: 14,
      backgroundColor: 'rgba(0,0,0,0.28)',
    },
    profileMenuSheet: {
      width: 280,
      borderRadius: 16,
      borderWidth: 1,
      overflow: 'hidden',
    },
    profileMenuItem: {
      minHeight: buklodVisual.size.row,
      paddingHorizontal: 12,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    profileMenuTitle: {
      fontSize: 14.5,
      fontWeight: '800',
    },
    profileMenuSubtitle: {
      marginTop: 2,
      fontSize: 12,
      lineHeight: 16,
    },
    avatarEditBadge: {
      position: 'absolute',
      right: 0,
      bottom: 0,
      width: 32,
      height: 32,
      borderRadius: 16,
      overflow: 'hidden',
      backgroundColor: theme.accent,
      borderWidth: 2.5,
      borderColor: theme.white,
      shadowColor: theme.shadow,
      shadowOffset: {
        width: 0,
        height: 2,
      },
      shadowOpacity: 0.2,
      shadowRadius: 5,
      elevation: 3,
    },
    avatarEditHit: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarHint: {
      marginTop: 0,
      fontSize: 11,
      lineHeight: 16,
      fontWeight: '900',
      letterSpacing: 0.15,
      textAlign: 'left',
    },
    avatarRing: {
      position: 'relative',
      padding: 3,
      borderWidth: 1.5,
      borderRadius: 64,
      zIndex: 2,
    },
    name: {
      marginTop: 3,
      paddingHorizontal: 0,
      fontSize: 25,
      lineHeight: 31,
      fontWeight: '900',
      letterSpacing: -0.7,
      textAlign: 'left',
    },
    meta: {
      marginTop: 4,
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '700',
      textAlign: 'left',
    },
    rolesWrap: {
      marginTop: 6,
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-start',
      gap: 6,
      paddingHorizontal: 2,
    },
    roleBadge: {
      minHeight: 29,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      justifyContent: 'center',
    },
    roleText: {
      fontSize: 13,
      fontWeight: '800',
    },
    signOutWrap: {
      paddingTop: 8,
      paddingHorizontal: 4,
      paddingBottom: 5,
    },
    footer: {
      marginTop: 10,
      marginBottom: 4,
      textAlign: 'center',
      fontSize: 12.5,
      lineHeight: 14,
      fontWeight: '800',
      letterSpacing: 0.8,
    },
  });
}

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConnectScreen, { type ConnectInboxMenuAction, type ConnectInboxMenuCommand } from '@/app/(tabs)/messages';
import { useAuth } from '@/providers/AuthProvider';
import { useCompliance } from '@/providers/ComplianceProvider';
import { useNotifications } from '@/providers/NotificationProvider';
import { StatusBar } from 'expo-status-bar';
import { useRuntimeConfig } from '@/providers/RuntimeConfigProvider';
import { signOutBuklodResilient } from '@/lib/buklodAuthResilience';
import { shouldRequireBuklodNativeUpdate } from '@/lib/buklodConnectStandalone';

const GREEN = '#68B516';
const INK = '#1E3814';

export default function BuklodConnectStandaloneHome() {
  const insets = useSafeAreaInsets();
  const { session, loading, hasRole } = useAuth();
  const { requiresAcceptance } = useCompliance();
  const { config } = useRuntimeConfig();
  const [signingOut, setSigningOut] = useState(false);
  const { unreadCount } = useNotifications();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuCommand, setMenuCommand] = useState<ConnectInboxMenuCommand | null>(null);
  const [requestCount, setRequestCount] = useState(0);
  useEffect(() => {
    if (!menuOpen) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { setMenuOpen(false); return true; });
    return () => listener.remove();
  }, [menuOpen]);

  if (loading && !session) return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={GREEN} />
      <Text style={styles.loading}>Opening BUKLOD Connect…</Text>
    </View>
  );
  if (!session) return <Redirect href="/(auth)/login" />;
  if (config?.maintenance_mode) return <Redirect href="/system/maintenance" />;
  // Connect's mandatory update overlay is controlled by its own root boundary.
  // Do not redirect users to Main's APK update screen.
  if (shouldRequireBuklodNativeUpdate(config)) return null;
  if (config?.pilot_access_required && !config?.pilot_access_granted) return <Redirect href="/system/pilot-access" />;
  if (requiresAcceptance) return <Redirect href="/privacy/consent" />;

  const confirmSignOut = () => Alert.alert('Sign out?', 'Sign out of BUKLOD Connect on this device?', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Sign out', style: 'destructive',
      onPress: () => {
        if (signingOut) return;
        setSigningOut(true);
        void signOutBuklodResilient().then(() => {
          router.replace('/(auth)/login');
        }).catch(() => {
          Alert.alert('Could not sign out', 'Check your connection and try again.');
        }).finally(() => setSigningOut(false));
      },
    },
  ]);

  const chooseInbox = (action: ConnectInboxMenuAction) => {
    setMenuOpen(false);
    setMenuCommand(previous => ({ action, sequence: (previous?.sequence ?? 0) + 1 }));
  };
  const openRoute = (path: string) => { setMenuOpen(false); router.push(path as any); };
  const menuItems: { label: string; icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; onPress: () => void; count?: number; danger?: boolean }[] = [
    { label: 'All conversations', icon: 'message-text-outline', onPress: () => chooseInbox('all') },
    { label: 'Unread', icon: 'email-outline', onPress: () => chooseInbox('unread') },
    { label: 'Archived', icon: 'archive-outline', onPress: () => chooseInbox('archived') },
    { label: 'Message requests', icon: 'message-plus-outline', onPress: () => chooseInbox('requests'), count: requestCount },
    { label: 'Theme & background', icon: 'palette-outline', onPress: () => chooseInbox('theme') },
    { label: 'Settings', icon: 'cog-outline', onPress: () => openRoute('/settings') },
    { label: 'Sounds & notifications', icon: 'volume-high', onPress: () => openRoute('/settings/sounds') },
    { label: 'Account security', icon: 'shield-lock-outline', onPress: () => openRoute('/account/security') },
    { label: 'Help & support', icon: 'help-circle-outline', onPress: () => openRoute('/help') },
    ...(hasRole('system_admin') ? [{ label: 'Connect safety reports', icon: 'shield-check-outline' as const, onPress: () => openRoute('/admin/content-reports') }] : []),
    { label: 'Log out', icon: 'logout-variant', danger: true, onPress: () => { setMenuOpen(false); confirmSignOut(); } },
  ];

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <LinearGradient colors={['#90D43A', '#69BA19']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.header}>
        <View style={styles.mark}>
          <MaterialCommunityIcons name="chat-processing" size={22} color={INK} />
        </View>
        <View style={styles.heading}>
          <Text style={styles.title} numberOfLines={1}>BUKLOD Connect</Text>
          <Text style={styles.subtitle} numberOfLines={1}>Messages · Calls · Push-to-Talk</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Connect alerts, ${unreadCount} unread`} onPress={() => router.push('/notifications')} style={styles.signOut}>
          <MaterialCommunityIcons name="bell-outline" size={22} color={INK} />
          {unreadCount > 0 && <View style={styles.badge}><Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text></View>}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Open Connect menu" accessibilityState={{expanded:menuOpen}} disabled={signingOut} onPress={() => setMenuOpen(value => !value)} style={styles.signOut}>
          <MaterialCommunityIcons name="menu" size={25} color={INK} />
          {requestCount > 0 && <View pointerEvents="none" style={styles.menuDot} />}
        </Pressable>
      </LinearGradient>
      <View style={styles.inbox}>
        <ConnectScreen menuCommand={menuCommand} onRequestCountChange={setRequestCount} />
      </View>
      <View style={[styles.nav, { paddingBottom: Math.max(10, insets.bottom) }]}>
        <View style={styles.navActive}>
          <MaterialCommunityIcons name="message-text" size={23} color="#437E0B" />
          <Text style={styles.navActiveLabel}>Connect</Text>
        </View>
        <Pressable style={styles.navAction} accessibilityRole="button" accessibilityLabel="Open Push-to-Talk" onPress={() => router.push('/personal-home/ptt')}>
          <MaterialCommunityIcons name="microphone" size={25} color={GREEN} />
          <Text style={styles.navLabel}>PTT Radio</Text>
        </Pressable>
        <Pressable style={styles.navAction} accessibilityRole="button" accessibilityLabel="Open Cluster features" onPress={() => router.push('/clusters' as any)}>
          <MaterialCommunityIcons name="account-group-outline" size={25} color={GREEN} />
          <Text style={styles.navLabel}>Cluster</Text>
        </Pressable>
      </View>
      {menuOpen && (
        <View style={styles.menuOverlay} accessibilityViewIsModal>
          <Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} />
          <View style={[styles.menuPanel, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={styles.menuHeading}>
              <Text style={styles.menuTitle}>Connect menu</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close Connect menu" onPress={() => setMenuOpen(false)} style={styles.menuClose}><MaterialCommunityIcons name="close" size={23} color={INK}/></Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {menuItems.map(item => (
                <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={item.label} disabled={item.danger && signingOut} onPress={item.onPress} style={({pressed})=>[styles.menuRow, pressed && styles.menuPressed]}>
                  <MaterialCommunityIcons name={item.icon} size={22} color={item.danger ? '#B42318' : INK} />
                  <Text style={[styles.menuLabel, item.danger && {color:'#B42318'}]}>{item.label}</Text>
                  {!!item.count && <Text style={styles.menuCount}>{item.count > 99 ? '99+' : item.count}</Text>}
                  <MaterialCommunityIcons name="chevron-right" size={18} color="#6F8660"/>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F3F9E9' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F9E9' },
  loading: { color: INK, marginTop: 14 },
  header: { minHeight: 60, paddingHorizontal: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 6, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  mark: { width: 34, height: 34, backgroundColor: '#EDFFD5', borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, minWidth: 0 },
  title: { fontSize: 18, color: '#17370B', fontWeight: '900', lineHeight: 22 },
  subtitle: { fontSize: 10, lineHeight: 13, fontWeight: '700', color: '#295D10', marginTop: 1 },
  signOut: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#E9FFD2', alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1E3814' },
  badgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '900' },
  menuDot: { position:'absolute', top:3, right:3, width:9, height:9, borderRadius:5, backgroundColor:'#C62828' },
  menuOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor:'rgba(21,45,12,0.35)', flexDirection:'row', justifyContent:'flex-end', zIndex:100, elevation:100 },
  menuPanel: { width:'82%', maxWidth:360, backgroundColor:'#F3F9E9', paddingHorizontal:12, shadowColor:'#17370B', shadowOpacity:0.18, shadowRadius:12, elevation:12 },
  menuHeading: { flexDirection:'row', alignItems:'center', justifyContent:'space-between', minHeight:48, paddingHorizontal:6, marginBottom:4 },
  menuTitle: { color:INK, fontSize:19, fontWeight:'900' },
  menuClose: { width:44, height:44, alignItems:'center', justifyContent:'center' },
  menuRow: { flexDirection:'row', alignItems:'center', gap:12, minHeight:48, borderRadius:12, paddingHorizontal:10, paddingVertical:6 },
  menuPressed: { backgroundColor:'#E4F7C8' },
  menuLabel: { flex:1, color:INK, fontSize:14, fontWeight:'700' },
  menuCount: { color:INK, backgroundColor:'#D5F3AC', borderRadius:10, overflow:'hidden', paddingHorizontal:6, fontWeight:'800', fontSize:11 },
  inbox: { flex: 1, overflow: 'hidden' },
  nav: { minHeight: 60, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#DDECCE', paddingTop: 5, paddingHorizontal: 12, flexDirection: 'row', justifyContent: 'space-around' },
  navActive: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9F8D3', borderRadius: 17, paddingVertical: 5 },
  navAction: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 5 },
  navActiveLabel: { color: '#437E0B', fontSize: 11, fontWeight: '900', marginTop: 2 },
  navLabel: { color: '#507043', fontSize: 11, fontWeight: '700', marginTop: 2 },
});

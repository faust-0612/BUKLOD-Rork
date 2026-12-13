import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { AppState, Platform } from 'react-native';

export type BuklodSoundCategory =
  | 'messages'
  | 'calls'
  | 'submissions'
  | 'community'
  | 'achievements'
  | 'buttons'
  | 'games';

export type BuklodSoundCue =
  | 'button'
  | 'message_sent'
  | 'message'
  | 'submission'
  | 'approval'
  | 'error'
  | 'community'
  | 'achievement'
  | 'alert'
  | 'university_certificate'
  | 'university_diploma'
  | 'university_bachelors'
  | 'university_masters';

export type BuklodSoundProfile='classic'|'gentle'|'celebration'|'original'|'focus'|'bright';
export const BUKLOD_SOUND_PROFILES:ReadonlyArray<{id:BuklodSoundProfile;name:string;hint:string}>=[
  {id:'classic',name:'Classic',hint:'Familiar BUKLOD tones'},
  {id:'gentle',name:'Gentle',hint:'Subtle & brief'},
  {id:'celebration',name:'Celebration',hint:'Lively feedback'},
  {id:'original',name:'Original',hint:'Distinct event sounds'},
  {id:'focus',name:'Focus',hint:'Quiet everyday feedback'},
  {id:'bright',name:'Bright',hint:'Crisp, upbeat feedback'},
];
const validProfile=(value:unknown):value is BuklodSoundProfile=>BUKLOD_SOUND_PROFILES.some(profile=>profile.id===value);
export type BuklodSoundVolume='low'|'balanced'|'high';
export type BuklodSoundSettings = Record<BuklodSoundCategory, boolean> & {
  quietHours: boolean;
  soundProfile: BuklodSoundProfile;
  volumeLevel: BuklodSoundVolume;
};

export const DEFAULT_BUKLOD_SOUND_SETTINGS: BuklodSoundSettings = {
  messages: true,
  calls: true,
  submissions: true,
  community: true,
  achievements: false,
  buttons: false,
  games: true,
  quietHours: false,
  soundProfile: 'classic',
  volumeLevel: 'balanced',
};

const SETTINGS_KEY = '@buklod_sounds_v1';
const sounds: Record<BuklodSoundCue, number> = {
  button: require('../../assets/sounds/buklod_message_sent.wav'),
  message_sent: require('../../assets/sounds/buklod_message_sent.wav'),
  message: require('../../assets/sounds/buklod_message.wav'),
  submission: require('../../assets/sounds/buklod_submission.wav'),
  approval: require('../../assets/sounds/buklod_approval.wav'),
  error: require('../../assets/sounds/buklod_error.wav'),
  community: require('../../assets/sounds/buklod_community.wav'),
  achievement: require('../../assets/sounds/buklod_achievement.wav'),
  alert: require('../../assets/sounds/buklod_alert.wav'),
  university_certificate: require('../../assets/sounds/buklod_gentle_achievement_20261113.wav'),
  university_diploma: require('../../assets/sounds/buklod_classic_achievement_20261113.wav'),
  university_bachelors: require('../../assets/sounds/buklod_celebration_achievement_20261113.wav'),
  university_masters: require('../../assets/sounds/buklod_achievement.wav'),
};

const categories: Record<BuklodSoundCue, BuklodSoundCategory> = {
  button: 'buttons',
  message_sent: 'messages',
  message: 'messages',
  submission: 'submissions',
  approval: 'submissions',
  error: 'submissions',
  community: 'community',
  achievement: 'achievements',
  alert: 'community',
  university_certificate: 'achievements',
  university_diploma: 'achievements',
  university_bachelors: 'achievements',
  university_masters: 'achievements',
};

const categoriesByPreference:Record<BuklodSoundCategory,true>={
  messages:true,calls:true,submissions:true,community:true,achievements:true,buttons:true,games:true
};
// Keep different sound sources for different events.
type BuklodSoundIdentity='message'|'community'|'achievement';
const PROFILE_EARCONS:Record<BuklodSoundProfile,Record<BuklodSoundIdentity,number>>={
  classic:{
    message:require('../../assets/sounds/buklod_classic_message_20261113.wav'),
    community:require('../../assets/sounds/buklod_classic_community_20261113.wav'),
    achievement:require('../../assets/sounds/buklod_classic_achievement_20261113.wav'),
  },
  gentle:{
    message:require('../../assets/sounds/buklod_gentle_message_20261113.wav'),
    community:require('../../assets/sounds/buklod_gentle_community_20261113.wav'),
    achievement:require('../../assets/sounds/buklod_gentle_achievement_20261113.wav'),
  },
  celebration:{
    message:require('../../assets/sounds/buklod_celebration_message_20261113.wav'),
    community:require('../../assets/sounds/buklod_celebration_community_20261113.wav'),
    achievement:require('../../assets/sounds/buklod_celebration_achievement_20261113.wav'),
  },
  original:{message:sounds.message,community:sounds.community,achievement:sounds.achievement},
  focus:{
    message:require('../../assets/sounds/buklod_gentle_message_20261113.wav'),
    community:require('../../assets/sounds/buklod_gentle_community_20261113.wav'),
    achievement:require('../../assets/sounds/buklod_classic_achievement_20261113.wav'),
  },
  bright:{
    message:require('../../assets/sounds/buklod_celebration_message_20261113.wav'),
    community:require('../../assets/sounds/buklod_classic_community_20261113.wav'),
    achievement:require('../../assets/sounds/buklod_celebration_achievement_20261113.wav'),
  },
};
function getSoundSource(cue:BuklodSoundCue):number {
  if(cue==='alert'||cue==='error'||cue.startsWith('university_')||settings.soundProfile==='original')return sounds[cue];
  const identity:BuklodSoundIdentity =
    cue==='message'||cue==='message_sent'||cue==='button'?'message':
    cue==='achievement'?'achievement':'community';
  return PROFILE_EARCONS[settings.soundProfile][identity];
}
const PROFILE_RATE:Record<BuklodSoundProfile,number>={classic:1,gentle:0.98,celebration:1.03,original:1,focus:0.95,bright:1.08};
const PROFILE_GAIN:Record<BuklodSoundProfile,number>={classic:1,gentle:0.8,celebration:0.95,original:0.9,focus:0.58,bright:0.88};
const VOLUME_LEVEL:Record<BuklodSoundVolume,number>={low:0.16,balanced:0.28,high:0.44};

const cooldownMs: Record<BuklodSoundCue, number> = {
  button: 150,
  message_sent: 160,
  message: 1800,
  submission: 700,
  approval: 1100,
  error: 1000,
  community: 5000,
  achievement: 1500,
  alert: 4000,
  university_certificate: 3000,
  university_diploma: 3000,
  university_bachelors: 3000,
  university_masters: 3000,
};

let settings = { ...DEFAULT_BUKLOD_SOUND_SETTINGS };
let hydrate: Promise<void> | null = null;
let activeCall = false;
let activeMessageThread: string | null = null;
const players = new Map<BuklodSoundCue, AudioPlayer>();
const lastPlayed = new Map<BuklodSoundCue, number>();

export async function getBuklodSoundSettings(): Promise<BuklodSoundSettings> {
  if (!hydrate) {
    hydrate = AsyncStorage.getItem(SETTINGS_KEY)
      .then(raw => {
        if (!raw) return;
        const persisted = JSON.parse(raw) as Partial<BuklodSoundSettings>;
        for (const key of Object.keys(categoriesByPreference) as BuklodSoundCategory[]) {
          if (typeof persisted[key] === 'boolean') settings[key] = persisted[key]!;
        }
        if (typeof persisted.quietHours==='boolean') settings.quietHours=persisted.quietHours;
        if (validProfile(persisted.soundProfile)) settings.soundProfile=persisted.soundProfile;
        if (['low','balanced','high'].includes(String(persisted.volumeLevel)))
          settings.volumeLevel=persisted.volumeLevel as BuklodSoundVolume;
      })
      .catch(error => {
        console.warn('BUKLOD sound settings load:', error);
      });
  }
  await hydrate;
  return { ...settings };
}

export async function saveBuklodSoundSettings(next: BuklodSoundSettings) {
  await getBuklodSoundSettings();
  const normalized = { ...DEFAULT_BUKLOD_SOUND_SETTINGS };
  for (const key of Object.keys(categoriesByPreference) as BuklodSoundCategory[])
    normalized[key] = Boolean(next[key]);
  normalized.quietHours = Boolean(next.quietHours);
  normalized.soundProfile = validProfile(next.soundProfile) ? next.soundProfile : 'classic';
  normalized.volumeLevel = ['low','balanced','high'].includes(next.volumeLevel)
    ? next.volumeLevel : 'balanced';
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(normalized));
  const soundChanged=settings.soundProfile!==normalized.soundProfile;
  settings = normalized;
  if(soundChanged){
    for (const player of players.values()){
      try{player.pause();player.release();}catch{/* disposed */}
    }
    players.clear();
  }
}

export function setBuklodCallSoundSuppressed(inCall: boolean) {
  activeCall = inCall;
  if(inCall)for(const player of players.values()){
    try{player.pause();}catch{/* optional UI player only */}
  }
}

export function setBuklodActiveMessageThread(threadId: string | null) {
  activeMessageThread = threadId;
}

export function isBuklodMessageThreadOpen(threadId: string | null | undefined) {
  return Boolean(threadId && activeMessageThread === threadId);
}

function isQuietHours() {
  if (!settings.quietHours) return false;
  const hour = new Date().getHours();
  return hour >= 22 || hour < 7;
}

/**
 * Foreground-only, optional UI feedback. Native call ringing and background
 * notifications remain the responsibility of Stream/Android/iOS, never this
 * player. No Supabase calls and no polling occur here.
 */
export async function playBuklodCue(cue: BuklodSoundCue, options?:{preview?:boolean}) {
  if (Platform.OS === 'web' || AppState.currentState !== 'active' || activeCall) return;
  const category = categories[cue];
  await getBuklodSoundSettings();
  if (AppState.currentState !== 'active' || activeCall) return;
  if (!options?.preview && (!settings[category] || (isQuietHours() && cue !== 'alert'))) return;
  const now = Date.now();
  if (!options?.preview && now - (lastPlayed.get(cue) ?? 0) < cooldownMs[cue]) return;
  lastPlayed.set(cue, now);
  try {
    let player = players.get(cue);
    const fresh = !player;
    if (!player) {
      player = createAudioPlayer(getSoundSource(cue), { updateInterval: 1000 });
      players.set(cue, player);
    }
    const gain=VOLUME_LEVEL[settings.volumeLevel]*PROFILE_GAIN[settings.soundProfile];
    player.volume=cue==='alert'?Math.min(0.6,gain+0.1):Math.min(0.55,gain);
    player.setPlaybackRate(PROFILE_RATE[settings.soundProfile]);
    // A newly constructed player may still be loading; seeking before it
    // becomes ready can reject and swallow the very first feedback sound.
    if (!fresh) await player.seekTo(0);
    // A call, background transition or profile change may occur during seek.
    if(activeCall||AppState.currentState!=='active'||players.get(cue)!==player)return;
    player.play();
  } catch (error) {
    // A failed tone must never block a real send, submission or navigation.
    console.warn('BUKLOD sound:', cue, error);
  }
}

export function classifyBuklodNotificationSound(kind: string): BuklodSoundCue | null {
  if (['direct_message', 'connect_message', 'cluster_message', 'scope_message'].includes(kind)) return 'message';
  if (/rejected|failed|error/.test(kind)) return 'error';
  if (/approved|accepted|verified|grade_released/.test(kind)) return 'approval';
  if (/submission|submitted|review/.test(kind)) return 'submission';
  if (/points|achievement|reward|milestone/.test(kind)) return 'achievement';
  if (/community|cluster|scope|organization|mention|invite/.test(kind)) return 'community';
  return null;
}

/** Synchronous cached game sound policy. Gameplay never waits on storage or network. */
export function isBuklodGameSoundEnabled(): boolean {
  if (!settings.games || activeCall) return false;
  if (settings.quietHours) {
    const hour = new Date().getHours();
    if (hour >= 22 || hour < 7) return false;
  }
  return true;
}
export function getBuklodGameSoundVolume(): number {
  return VOLUME_LEVEL[settings.volumeLevel];
}

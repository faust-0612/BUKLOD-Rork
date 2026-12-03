import {useMemo} from 'react';
import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import {isGenesisPreviewBuild} from './genesisContract';
/** Season-owned translucent surfaces. Keep legacy palettes unchanged outside Genesis. */
export const GENESIS_HOME_SURFACE = {
  card: 'rgba(16,30,60,0.82)',
  inset: 'rgba(35,56,88,0.72)',
  border: 'rgba(240,212,155,0.38)',
  ink: '#F8FAFF',
  muted: '#C7D5EE',
  accent: '#65D8CC',
  gold: '#F0D49B',
  warning: '#FFD39A',
  critical: '#FFD0C6',
  errorSurface: 'rgba(85,35,49,0.82)',
  button: 'rgba(30,106,97,0.92)',
} as const;
export function genesisHomeColor(legacy: string, role: keyof typeof GENESIS_HOME_SURFACE): string {
  return isGenesisPreviewBuild() ? GENESIS_HOME_SURFACE[role] : legacy;
}

/** Daylight glass preserves the season's own visual identity. */
export const GENESIS_LIGHT_HOME_SURFACE:Record<keyof typeof GENESIS_HOME_SURFACE,string>={
  card:'rgba(255,254,250,0.86)',inset:'rgba(227,237,244,0.88)',
  border:'rgba(117,141,165,0.65)',ink:'#152740',muted:'#516179',
  accent:'#16665F',gold:'#76501A',warning:'#785113',critical:'#A32D40',
  errorSurface:'rgba(255,235,235,0.94)',button:'#16665F',
};
export type GenesisHomeColor=(legacy:string,role:keyof typeof GENESIS_HOME_SURFACE)=>string;
export function resolveGenesisHomeColor(legacy:string,role:keyof typeof GENESIS_HOME_SURFACE,genesis:boolean,light:boolean):string{
 return genesis?(light?GENESIS_LIGHT_HOME_SURFACE:GENESIS_HOME_SURFACE)[role]:legacy;
}
export function useGenesisHomeColor():GenesisHomeColor{
 const {paletteId}=useBuklodTheme();
 const genesis=isGenesisPreviewBuild(),light=paletteId==='cloudWhite';
 return useMemo(()=> (legacy:string,role:keyof typeof GENESIS_HOME_SURFACE)=>resolveGenesisHomeColor(legacy,role,genesis,light),[genesis,light]);
}

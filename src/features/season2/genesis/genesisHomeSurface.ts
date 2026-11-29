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

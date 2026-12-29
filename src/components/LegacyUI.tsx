// Static shared.screen and shared text use the light palette even in Night Pine.
// Keep their surfaces paired. Theme-aware screens continue to import UI directly.
import type { ComponentProps } from 'react';
import { Card as ThemeCard } from './UI';
import { colors } from '@/lib/theme';
export * from './UI';
export { ReadableFaithSectionTitle as SectionTitle } from './education/ReadableFaithSurface';

export function Card({ children, style }: ComponentProps<typeof ThemeCard>) {
  const surface = { backgroundColor: colors.white, borderColor: colors.line };
  return <ThemeCard style={[surface, ...(Array.isArray(style) ? style : style ? [style] : [])]}>
    {children}
  </ThemeCard>;
}

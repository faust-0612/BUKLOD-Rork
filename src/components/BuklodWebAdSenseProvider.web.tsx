import React, { createElement, useEffect, type ReactNode } from 'react';

import { ensureWebAdSense } from '@/lib/buklodAdSenseWeb';
export { buklodAdSenseTechnicalState } from '@/lib/buklodAdSenseWeb';

export default function BuklodWebAdSenseProvider({
  children,
}: {
  children: ReactNode;
}) {
  useEffect(() => {
    ensureWebAdSense();
  }, []);

  return createElement(
    'div',
    {
      'google-side-rail-overlap': 'false',
      'data-buklod-adsense': 'web-only',
      style: {
        display: 'flex',
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        width: '100%',
      },
    } as any,
    children,
  );
}

import { useEffect } from 'react';
import type { Route } from './route';

/** On a website: the page a sign-in leads back to (`apps/cte/src/webReader.ts` and the older pages write it). */
export const signInReturnKey = (appKey: string) => `${appKey}:reader-return`;

export function forgetSignInReturn(appKey: string): void {
  try { window.sessionStorage.removeItem(signInReturnKey(appKey)); } catch { /* no session store: nothing was kept */ }
}

/** Anywhere but the sign-in pages the person has moved on: a later sign-in stays where it is made, and opens no checkout. */
export function useSignInReturn(appKey: string, route: Route, website: boolean): void {
  const signingIn = (route.name === 'tab' && route.tab === 'account') || route.name === 'magicLink' || route.name === 'setupPassword';
  useEffect(() => { if (website && !signingIn) forgetSignInReturn(appKey); }, [appKey, route, website, signingIn]);
}

import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { AuthUser } from '@libraryofages/auth';

/** Counts the times the reader came back to the phone app from another one (0 until the first). Always 0 on the web. */
export function usePhoneReturns(platform: 'web' | 'ios' | 'android'): number {
  const [returns, setReturns] = useState(0);
  useEffect(() => {
    if (platform === 'web') return;
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') away = true;
      else if (state === 'active' && away) { away = false; setReturns((n) => n + 1); }
    });
    return () => sub.remove();
  }, [platform]);
  return returns;
}

/**
 * What the account owns, as the server last said it (`entitlement` in /api/user), as one comparable value. Only the parts
 * that change what can be opened: the answer also carries dates that differ every time.
 */
export function ownedBy(user: AuthUser | null): string {
  const e = (user as { entitlement?: { is_supporter?: unknown; owned_products?: unknown; catalogue_unlocked?: unknown } } | null)?.entitlement;
  return JSON.stringify([e?.is_supporter, e?.owned_products, e?.catalogue_unlocked]);
}

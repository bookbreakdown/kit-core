import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../AuthProvider';
import { authErrorMessage } from '../errors';
import type { AuthOutcome } from '../types';
import { useAuthUi } from './context';
import { Btn, ErrorLine, Stack, Txt } from './primitives';

/**
 * The page an emailed sign-in link opens (`/auth/magic-link/:token`). It verifies the token once, then hands the
 * outcome to the host: `session` (signed in), or `challenge` / `deleted` (the sign-in surface is open on that step).
 */
export function MagicLinkLanding({ token, onDone }: { token: string; onDone(outcome: AuthOutcome['kind']): void }) {
  const auth = useAuth();
  const { client, copy, colors } = useAuthUi();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const started = useRef<string | null>(null);
  const finish = useRef(onDone); finish.current = onDone;

  useEffect(() => {
    if (started.current === token) return; // a link is single-use: never verify it twice (StrictMode, re-render)
    started.current = token;
    auth.verifyMagicLink(token)
      .then((kind) => { setDone(true); if (kind !== 'session') auth.openAuth(); finish.current(kind); })
      .catch((e: unknown) => setError(authErrorMessage(e, client.labels)));
  }, [auth, client.labels, token]);

  if (error) {
    return (
      <Stack testID="magic-link-error">
        <ErrorLine error={error} testID="magic-link-error-text" />
        <Btn label={copy.linkFailedHome} variant="secondary" onPress={() => { auth.openAuth(); finish.current('returning'); }} testID="magic-link-home" />
      </Stack>
    );
  }
  return (
    <View testID="magic-link-landing" style={{ alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
      <ActivityIndicator color={colors.accent} />
      <Txt variant="muted" testID="magic-link-status">{done ? copy.signedIn : copy.signingIn}</Txt>
    </View>
  );
}

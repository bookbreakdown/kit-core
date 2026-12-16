import { Image } from 'react-native';
import { useAuthUi } from './context';
import { Btn } from './primitives';

/** Native (iOS): the host wraps expo-apple-authentication; the identity token goes to POST /api/auth/apple/token. */
export function AppleButton({ onToken, onError, busy }: { onToken(identityToken: string, name: string | null): void; onError(message: string): void; busy?: boolean; nonce?: string; state?: string }) {
  const { appleNative, copy } = useAuthUi();
  if (!appleNative?.available) return null;
  const press = () => {
    appleNative.signIn().then((r) => onToken(r.identityToken, r.name ?? null), (e: unknown) => {
      const m = e instanceof Error ? e.message : String(e);
      if (!/cancel/i.test(m)) onError(m); // closing Apple's sheet is not an error
    });
  };
  return <Btn label={copy.continueWithApple} variant="apple" onPress={press} loading={busy} testID="auth-apple"
    leading={<Image source={require('./assets/apple.png')} style={{ width: 18, height: 18 }} accessible={false} />} />;
}

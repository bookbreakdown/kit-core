import { Image } from 'react-native';
import { useAuthUi } from './context';
import { Btn } from './primitives';

/** Native: the host's Google SDK returns an ID token (configured by the host with this app's client ids). */
export function GoogleButton({ onToken, onError, busy }: { onToken(idToken: string): void; onError(message: string): void; busy?: boolean; nonce?: string; state?: string }) {
  const { googleNative, copy } = useAuthUi();
  if (!googleNative) return null;
  const press = () => { googleNative.signIn().then(onToken, (e: unknown) => onError(e instanceof Error ? e.message : String(e))); };
  return <Btn label={copy.continueWithGoogle} variant="google" onPress={press} loading={busy} testID="auth-google"
    leading={<Image source={require('./assets/google.png')} style={{ width: 18, height: 18 }} accessible={false} />} />;
}

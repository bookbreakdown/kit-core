import { useMemo, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AuthProvider, AuthUiProvider, createAuthClient, createTrustedDevice, guardedSession, localStorageSession, MagicLinkLanding, ManageAccount,
  PasswordSetupScreen, SignInFlow, useAuth, type AuthConfig, type KvLike, type SessionStorage,
} from '@libraryofages/auth';
import type { RootStackParamList } from './navigation';
import { READER_THEMES } from './themes';

/**
 * The auth demo host: the shared screens against a real account API (the dev API, never production).
 * `EXPO_PUBLIC_AUTH_API_BASE` is inlined at export; the default is the local dev API.
 * `?providers=all` on the web adds placeholder Google and Apple ids, to show their buttons render (they cannot sign in).
 */
const API_BASE = process.env.EXPO_PUBLIC_AUTH_API_BASE || 'http://127.0.0.1:8130';
const search = Platform.OS === 'web' && typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
const ALL_PROVIDERS = search?.get('providers') === 'all';

const memory = new Map<string, string>();
const kv: KvLike = Platform.OS === 'web'
  ? { get: async (k) => window.localStorage.getItem(`demo:${k}`), set: async (k, v) => window.localStorage.setItem(`demo:${k}`, v), del: async (k) => window.localStorage.removeItem(`demo:${k}`) }
  : { get: async (k) => memory.get(k) ?? null, set: async (k, v) => { memory.set(k, v); }, del: async (k) => { memory.delete(k); } };
const nativeSession: SessionStorage = { get: async () => memory.get('session') ?? null, set: async (t) => { memory.set('session', t); }, clear: async () => { memory.delete('session'); } };

export const AUTH_CONFIG: AuthConfig = {
  apiBase: API_BASE,
  app: 'ethiopiancanon',
  brand: { name: 'Kit Playground', accountName: 'your Clear Text Editions account' },
  providers: {
    password: true, magicLink: true,
    google: ALL_PROVIDERS ? { webClientId: '000000000000-placeholder.apps.googleusercontent.com', iosClientId: null } : null,
    apple: ALL_PROVIDERS ? { serviceId: 'com.example.placeholder.web' } : null,
  },
  twoFactor: { rememberDevice: true },
};

let deviceId: string | null = null;
const deviceName = async () => {
  deviceId ??= (await kv.get('device')) ?? `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  await kv.set('device', deviceId);
  return `${Platform.OS === 'web' ? 'web' : 'android'}:${deviceId}`;
};

export function AuthHost({ children }: { children: ReactNode }) {
  const client = useMemo(() => createAuthClient({
    config: AUTH_CONFIG,
    session: guardedSession(Platform.OS === 'web' ? localStorageSession('demo:session') : nativeSession),
    trustedDevice: createTrustedDevice(kv),
    headers: () => ({ 'X-App-Platform': Platform.OS, 'X-App-Version': '0.0.1' }),
  }), []);
  return (
    <AuthProvider client={client} kv={kv} deviceName={deviceName}>
      <AuthUiProvider client={client} theme={READER_THEMES.light} platform={Platform.OS}>{children}</AuthUiProvider>
    </AuthProvider>
  );
}

function Page({ children, testID }: { children: ReactNode; testID: string }) {
  return (
    <ScrollView style={{ backgroundColor: READER_THEMES.light.colors.background }} contentContainerStyle={styles.page} testID={testID}>
      <View style={styles.column}>{children}</View>
    </ScrollView>
  );
}

/** `/auth`: signed out → the sign-in surface; signed in → manage account. */
export function AuthDemoScreen() {
  const auth = useAuth();
  if (auth.status === 'restoring') return <Page testID="auth-demo-restoring"><View /></Page>;
  return (
    <Page testID="auth-demo">
      {auth.status === 'signed-in' ? <ManageAccount /> : <SignInFlow kv={kv} />}
    </Page>
  );
}

/** `/auth/magic-link/:token`: the emailed link lands here. */
export function MagicLinkDemoScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'MagicLinkDemo'>) {
  return (
    <Page testID="magic-link-demo">
      <MagicLinkLanding token={route.params.token} onDone={() => navigation.reset({ index: 0, routes: [{ name: 'AuthDemo' }] })} />
    </Page>
  );
}

/** `/auth/setup-password/:token?email=`: the password link lands here. */
export function PasswordSetupDemoScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'PasswordSetupDemo'>) {
  return (
    <Page testID="password-setup-demo">
      <PasswordSetupScreen email={route.params.email ?? ''} token={route.params.token} onDone={() => navigation.reset({ index: 0, routes: [{ name: 'AuthDemo' }] })} />
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 20, alignItems: 'center' },
  column: { width: '100%', maxWidth: 440, gap: 12 },
});

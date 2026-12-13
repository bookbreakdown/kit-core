import { useEffect, useMemo, useState } from 'react';
import { BackHandler, Linking, Platform, ScrollView, Text } from 'react-native';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { localStorageSession } from '@libraryofages/auth';
import { HtmlAudioEngine, createEngine, forceEngineSetupFailures } from '@libraryofages/player';
import { ShellApp, VerticalConfigError, browserHistory, memoryHistory, verticalFromFiles, type RouteHistory, type ShellHost, type VerticalConfig } from '@libraryofages/shell';
import { nativeStore } from './src/storeBilling';
import { fileKv, fileSession, webKv } from './src/storage';

/**
 * The CTE host: the vertical chosen at build (`APP_VERTICAL`, embedded by app.config.ts) validated at boot and handed
 * to the shared shell. Everything here is platform plumbing (storage, the audio engine, links, safe areas); nothing is
 * about any one vertical.
 */
const extra = (Constants.expoConfig?.extra ?? {}) as { verticalJson?: string; themeJson?: string; consumerArtwork?: string };
let config: ReturnType<typeof verticalFromFiles> | null = null;
let bootError: string | null = null;
try {
  // app.config.ts embeds the two files as JSON text (Expo's config processing would turn their nulls into {}).
  config = verticalFromFiles(JSON.parse(extra.verticalJson ?? 'null'), JSON.parse(extra.themeJson ?? 'null'));
} catch (e) {
  bootError = e instanceof VerticalConfigError ? e.message : `This build has no vertical: ${String(e)}`;
}

const web = Platform.OS === 'web';
const kv = web ? webKv(`${config?.key ?? 'cte'}:`) : fileKv(`${config?.key ?? 'cte'}-kv.json`);
const session = web ? localStorageSession(`${config?.key ?? 'cte'}:session`) : fileSession(`${config?.key ?? 'cte'}-session`);
// Acceptance check 30 (development builds only; inert in release builds): EXPO_PUBLIC_CTE_FORCE_AUDIO_SETUP_FAILURES=1
// makes the first audio setup fail, so the "Audio couldn't start" error and its retry can be seen on a device.
if (__DEV__) forceEngineSetupFailures(Number(process.env.EXPO_PUBLIC_CTE_FORCE_AUDIO_SETUP_FAILURES ?? 0));
/** The link the app was opened with: a deep link opens its screen; without one the shell restores the saved screen. */
const launchUrl = web ? undefined : () => Linking.getInitialURL();
const engineFactory = () => (web ? new HtmlAudioEngine(() => { const a = new Audio(); (window as unknown as { __shellAudio?: HTMLAudioElement }).__shellAudio = a; return a; }) : createEngine());

function useBrowserConfig(base: VerticalConfig | null) {
  const discover = web && !!base?.consumer && typeof window !== 'undefined' && window.isSecureContext;
  const [resolved, setResolved] = useState<VerticalConfig | null>(discover ? null : base);
  useEffect(() => {
    if (!base || !discover) return;
    const controller = new AbortController();
    let mounted = true;
    const timeout = setTimeout(() => controller.abort(), 3500);
    fetch(`${base.content.apiBase}/api/app/config`, {
      headers: { 'X-App': base.key, Accept: 'application/json' }, signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return base;
      const { data } = await response.json();
      const google = data?.google?.web_client_id;
      const apple = data?.apple?.service_id;
      return {
        ...base,
        auth: {
          ...base.auth,
          google: typeof google === 'string' && google.trim() ? { webClientId: google, iosClientId: null } : null,
          apple: window.location.protocol === 'https:' && typeof apple === 'string' && apple.trim() ? { serviceId: apple } : null,
        },
      };
    }).catch(() => base).then(value => { if (mounted) setResolved(value); })
      .finally(() => clearTimeout(timeout));
    return () => { mounted = false; clearTimeout(timeout); controller.abort(); };
  }, [base, discover]);
  return resolved;
}

/** On a phone the route is a memory stack fed by the app's links (`<scheme>://read/…`, the magic link's https URL). */
function useNativeHistory(): RouteHistory | undefined {
  const history = useMemo(() => {
    if (!web) return memoryHistory('/');
    if (!config?.consumer && process.env.EXPO_PUBLIC_CTE_SHARED_WEB_READER !== '1') return undefined;
    const browser = browserHistory();
    // The public websites link to /signin. Use the same account route and keep the original link parameters.
    if (typeof window !== 'undefined' && /^\/signin\/?$/.test(window.location.pathname)) {
      browser.replace(`/account${window.location.search}${window.location.hash}`);
    }
    return {
      ...browser,
      push: (path: string) => {
        if (path.startsWith('/read/')) window.location.assign(path);
        else browser.push(path);
      },
    };
  }, []);
  useEffect(() => {
    if (web || !history) return;
    // The media notification's tap (`trackplayer://notification.click`) only brings the app back: it is not a screen.
    const open = (url: string | null) => { if (url && !/^trackplayer:/i.test(url)) history.push(url.replace(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*\.[^/]*)?/i, '/').replace(/^\/+/, '/')); };
    void Linking.getInitialURL().then(open);
    const sub = Linking.addEventListener('url', (e) => open(e.url));
    const back = Platform.OS === 'android' ? BackHandler.addEventListener('hardwareBackPress', history.back) : null;
    return () => { sub.remove(); back?.remove(); };
  }, [history]);
  return history;
}

function Host() {
  const insets = useSafeAreaInsets();
  const history = useNativeHistory();
  const vertical = useBrowserConfig(config);
  if (!config) {
    return <ScrollView contentContainerStyle={{ padding: 24 }}><Text testID="cte-boot-error" selectable>{bootError}</Text></ScrollView>;
  }
  if (!vertical) return <Text accessibilityRole="progressbar">Loading {config.identity.name}…</Text>;
  const host: ShellHost = {
    platform: web ? 'web' : Platform.OS === 'ios' ? 'ios' : 'android',
    consumerArtwork: extra.consumerArtwork,
    appVersion: String(Constants.expoConfig?.version ?? '0.0.0'),
    kv, session, engineFactory, history, nativeStore, launchUrl,
    insets: { top: insets.top, bottom: insets.bottom },
  };
  return <ShellApp config={vertical} host={host} />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <Host />
    </SafeAreaProvider>
  );
}

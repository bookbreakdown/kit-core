import { useEffect, useMemo, useState } from 'react';
import { BackHandler, Linking, Platform, ScrollView, Text } from 'react-native';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { localStorageSession, type ExternalProvider } from '@libraryofages/auth';
import { HtmlAudioEngine, createEngine, forceEngineSetupFailures } from '@libraryofages/player';
import { ShellApp, VerticalConfigError, browserHistory, memoryHistory, verticalFromFiles, type RouteHistory, type ShellHost, type VerticalConfig } from '@libraryofages/shell';
import { isProviderReturn, providerReturnUrl } from '@libraryofages/kit-core';
import { nativeProviderHandoff } from './src/providerHandoff';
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
const launchUrl = web ? undefined : async () => {
  const initial = await Linking.getInitialURL();
  return initial && !isProviderReturn(initial) ? initial : null;
};
const handoffId = web && typeof window !== 'undefined'
  ? new URLSearchParams(window.location.search).get('provider_handoff') : null;
const engineFactory = () => (web ? new HtmlAudioEngine(() => { const a = new Audio(); (window as unknown as { __shellAudio?: HTMLAudioElement }).__shellAudio = a; return a; }) : createEngine());

function useProviderConfig(base: VerticalConfig | null) {
  const browser = web && !!(base?.consumer || handoffId) && typeof window !== 'undefined' && window.isSecureContext;
  const [resolved, setResolved] = useState<VerticalConfig | null>(browser ? null : base);
  const [providers, setProviders] = useState<ExternalProvider[]>([]);
  useEffect(() => {
    if (!base || (web && !browser)) return;
    const controller = new AbortController();
    let mounted = true;
    const timeout = setTimeout(() => controller.abort(), 3500);
    fetch(`${base.content.apiBase}/api/app/config`, {
      headers: { 'X-App': base.key, 'X-App-Platform': Platform.OS, Accept: 'application/json' }, signal: controller.signal,
    }).then(async response => {
      if (!response.ok || !mounted) return;
      const { data } = await response.json();
      if (!mounted) return;
      if (!web) {
        const supported = data?.native_provider_sign_in;
        if (Array.isArray(supported)) setProviders(supported.filter((p): p is ExternalProvider => p === 'google' || p === 'apple'));
        return;
      }
      const google = data?.google?.web_client_id;
      const apple = data?.apple?.service_id;
      setResolved({
        ...base,
        auth: {
          ...base.auth,
          google: typeof google === 'string' && google.trim() ? { webClientId: google, iosClientId: null } : null,
          apple: window.location.protocol === 'https:' && typeof apple === 'string' && apple.trim() ? { serviceId: apple } : null,
        },
      });
    }).catch(() => {}).finally(() => {
      clearTimeout(timeout);
      if (browser && mounted) setResolved((v) => v ?? base);
    });
    return () => { mounted = false; clearTimeout(timeout); controller.abort(); };
  }, [base, browser]);
  const adapter = useMemo(() => !web && base && providers.length ? nativeProviderHandoff(base.identity.scheme, providers) : undefined,
    [base, providers]);
  return { vertical: resolved, adapter };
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
    const open = (url: string | null) => { if (url && !isProviderReturn(url) && !/^trackplayer:/i.test(url)) history.push(url.replace(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*\.[^/]*)?/i, '/').replace(/^\/+/, '/')); };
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
  const { vertical, adapter } = useProviderConfig(config);
  useEffect(() => {
    if (!handoffId) return;
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    // Google checks the HTTPS origin on its button iframe. Keep the handoff path and query private.
    meta.content = 'strict-origin';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  if (!config) {
    return <ScrollView contentContainerStyle={{ padding: 24 }}><Text testID="cte-boot-error" selectable>{bootError}</Text></ScrollView>;
  }
  if (!vertical) return <Text accessibilityRole="progressbar">Loading {config.identity.name}…</Text>;
  const host: ShellHost = {
    platform: web ? 'web' : Platform.OS === 'ios' ? 'ios' : 'android',
    consumerArtwork: extra.consumerArtwork,
    appVersion: String(Constants.expoConfig?.version ?? '0.0.0'),
    kv, session, engineFactory, history, nativeStore, launchUrl,
    authUi: { providerHandoff: adapter },
    ...(handoffId ? { browserHandoff: {
      id: handoffId,
      onReturn: (code: string | null) => {
        const query = new URLSearchParams({ state: handoffId, ...(code ? { code } : { cancelled: '1' }) });
        window.location.assign(`${providerReturnUrl(vertical.identity.scheme)}?${query}`);
      },
    } } : {}),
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

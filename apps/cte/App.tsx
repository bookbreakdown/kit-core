import { useEffect, useMemo } from 'react';
import { Linking, Platform, ScrollView, Text } from 'react-native';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { localStorageSession } from '@libraryofages/auth';
import { HtmlAudioEngine, createEngine } from '@libraryofages/player';
import { ShellApp, VerticalConfigError, browserHistory, memoryHistory, verticalFromFiles, type RouteHistory, type ShellHost } from '@libraryofages/shell';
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
const engineFactory = () => (web ? new HtmlAudioEngine(() => { const a = new Audio(); (window as unknown as { __shellAudio?: HTMLAudioElement }).__shellAudio = a; return a; }) : createEngine());

/** On a phone the route is a memory stack fed by the app's links (`<scheme>://read/…`, the magic link's https URL). */
function useNativeHistory(): RouteHistory | undefined {
  const history = useMemo(() => {
    if (!web) return memoryHistory('/');
    if (!config?.consumer && process.env.EXPO_PUBLIC_CTE_SHARED_WEB_READER !== '1') return undefined;
    const browser = browserHistory();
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
    const open = (url: string | null) => { if (url) history.push(url.replace(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*\.[^/]*)?/i, '/').replace(/^\/+/, '/')); };
    void Linking.getInitialURL().then(open);
    const sub = Linking.addEventListener('url', (e) => open(e.url));
    return () => sub.remove();
  }, [history]);
  return history;
}

function Host() {
  const insets = useSafeAreaInsets();
  const history = useNativeHistory();
  if (!config) {
    return <ScrollView contentContainerStyle={{ padding: 24 }}><Text testID="cte-boot-error" selectable>{bootError}</Text></ScrollView>;
  }
  const host: ShellHost = {
    platform: web ? 'web' : Platform.OS === 'ios' ? 'ios' : 'android',
    consumerArtwork: extra.consumerArtwork,
    appVersion: String(Constants.expoConfig?.version ?? '0.0.0'),
    kv, session, engineFactory, history,
    insets: { top: insets.top, bottom: insets.bottom },
  };
  return <ShellApp config={config} host={host} />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <Host />
    </SafeAreaProvider>
  );
}

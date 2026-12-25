import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Keyboard, Platform, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import {
  AuthProvider, AuthUiProvider, Btn, ProviderHandoffScreen, createAuthClient, createTrustedDevice, guardedSession, lastUserId, useAuth,
  type AuthUiProps, type KvLike, type SessionStorage,
} from '@libraryofages/auth';
import { ProgressSync, httpProgressTransport, type ListeningPosition, type PositionStore, type ProgressStore, type ReadingPosition, type SyncKind, type ValidityPolicy, type BundleManifest } from '@libraryofages/kit-core';
import { createConnectivity, DownloadsProvider, useDownloadsOptional, type BundleStorage, type Connectivity } from '@libraryofages/downloads';
import { AUDIO_START_ERROR, FullPlayerSheet, MINI_PLAYER_HEIGHT, MiniPlayer, PlayerProvider, kvNowPlayingStore, type AudioEngine, type NowPlayingRecord, type NowPlayingStore } from '@libraryofages/player';
import { ReaderDialog, type PageHostComponent, type SettingsStore } from '@libraryofages/reader';
import { authConfig, readerThemes, sells, type ShellTab, type VerticalConfig } from './config';
import { createContentClient, type OfferBlock, type Offers } from './content';
import { ShellContext, useShell, type ShellContextValue } from './context';
import type { NativeStore } from './storeBilling';
import { useStoreBilling } from './useStoreBilling';
import { ownedBy, usePhoneReturns } from './usePhoneReturns';
import { OfferSheet } from './Offer';
import { browserHistory, memoryHistory, useShellRoute, type RouteHistory } from './route';
import { useSignInReturn } from './signInReturn';
import { AccountScreen, CollectionScreen, CourseScreen, MagicLinkScreen, Page, PasswordSetupRoute, TabScreen, WorkScreen } from './screens';
import { NativeDocumentScreen, ReaderScreen } from './ReaderScreen';
import { ConsumerHome } from './ConsumerHome';
import { useLocalDay } from './aquinas/useLocalDay';
import { usePlayerOptional } from '@libraryofages/player';
import { Today } from './aquinas/Today';
import { NativeHomeScreen } from './NativeHomeScreen';
import { NativeNavigationMenu } from './NativeNavigationMenu';
import { useNavigationMenu } from './NativeNavigationEntry';
import { NativeListeningPreferencesProvider } from './NativeListeningPreferences';
import { NativeCanonPlaybackProvider, useNativeCanonPlayback } from './NativeCanonPlayback';
import { NativeCatalogueList } from './NativeNavigationLists';
import { ConsumerNav } from './ConsumerUI';
import { NavigatorProvider, useNavigator } from './navigator/NavigatorProvider';
import { nowPlayingStorageKey, restoresPlace, shellPlaylistRestore, useAuthSettled, useRoutePersistence } from './placeRestore';
import type { Playlist } from '@libraryofages/kit-core';
import { ContinuousPlaybackProvider, useContinuousPlayback } from './navigator/ContinuousPlayback';
import { PlayerHostBridge, type PlayerHostHooks } from './navigator/playerBridge';
import { NavigatorSummaryTip } from './NativeListeningPreferences';
import type { UnlockIntent, WebReader } from './webReader';
import { usePendingLibrary } from './library';
import { ListenButton, ListenDock, ListenResumeProvider } from './listen/ListenButton';

/**
 * One-app G5: the config-driven app shell. A vertical is a `VerticalConfig` plus content; this component wires the shared
 * reader, player, downloads and sign-in once, and renders the configured tabs and home sections from the content API.
 * There is no vertical-specific screen: anything a vertical still needs code for is a gap to close here.
 *
 * The host (apps/cte) gives only platform pieces: where to keep keys and the session, and (in tests) fakes.
 */
export interface ShellHost {
  platform: 'web' | 'android' | 'ios';
  consumerArtwork?: string;
  appVersion: string;
  /** Device key/value store (settings, places, the last user). */
  kv: KvLike;
  /** Where the session token is kept (secure store on a phone, localStorage on the web). */
  session: SessionStorage;
  /** Default: the browser history on the web, memory on a phone. */
  history?: RouteHistory;
  /**
   * The link the app was launched with (a phone: `Linking.getInitialURL`). A deep link opens its own screen; without one
   * the shell puts back the screen saved before the app was closed or killed (Chunk 9b).
   */
  launchUrl?: () => Promise<string | null>;
  /** Safe areas from the host (status bar, gesture bar). */
  insets?: { top: number; bottom: number };
  /** The host's purchase step (store SDK). Only used when the vertical sells something. */
  purchase?: (offer: OfferBlock) => void;
  /** A website: show books, articles and the player with this shell's own reader. Absent: its older reader does, as before. */
  webReader?: WebReader;
  /** Native one-time store unlocks. Web hosts leave this unset. */
  nativeStore?: NativeStore;
  /** Native sign-in adapters (Google, Apple), passed to the auth screens as given. */
  authUi?: Pick<AuthUiProps, 'googleNative' | 'appleNative' | 'providerHandoff' | 'renderQr' | 'copyText'>;
  browserHandoff?: { id: string; onReturn(code: string | null): void };
  /** Tests and special hosts. */
  engineFactory?: () => AudioEngine;
  hostComponent?: PageHostComponent;
  downloadsStorage?: BundleStorage;
  connectivity?: Connectivity;
  fetch?: typeof fetch;
}

/** The tab bar's height above the bottom inset (a 13 pt label with 12 pt padding), for overlays kept clear of it. */
const TAB_BAR_HEIGHT = 46;
const TAB_LABELS: Record<ShellTab, string> = { home: 'Home', library: 'Library', listen: 'Listen', daily: 'Today', courses: 'Courses', account: 'Account' };

function kvStores(kv: KvLike) {
  const settingsStore: SettingsStore = { get: (k) => kv.get(`settings:${k}`), set: (k, v) => kv.set(`settings:${k}`, v) };
  const positionStore: PositionStore = {
    load: async (id) => { const raw = await kv.get(`pos:${id}`); try { return raw ? (JSON.parse(raw) as ReadingPosition) : null; } catch { return null; } },
    save: (id, p) => kv.set(`pos:${id}`, JSON.stringify(p)),
  };
  const progressStore: ProgressStore = {
    load: async (id) => { const raw = await kv.get(`listen:${id}`); try { return raw ? (JSON.parse(raw) as ListeningPosition) : null; } catch { return null; } },
    save: (id, p) => kv.set(`listen:${id}`, JSON.stringify(p)),
  };
  return { settingsStore, positionStore, progressStore };
}

/** Until a phone knows whose places these are, it keeps none: the next person on it must not find them. */
const nobodysPlaces = {
  positionStore: { load: async () => null, save: async () => {} } satisfies PositionStore,
  progressStore: { load: async () => null, save: async () => {} } satisfies ProgressStore,
};

/** A place as the app kept it before the sync stores did (`pos:` and `listen:` keys, which do not say whose it was). */
async function earlierPlace(kv: KvLike, kind: SyncKind, key: string): Promise<unknown> {
  const raw = kind === 'reading' ? await kv.get(`pos:${key}`) : kind === 'listening' ? await kv.get(`listen:${key}`) : null;
  return raw ? JSON.parse(raw) : null;
}

/** Downloads: a pack is playable while the server's offline window allows it (the server decides; no window = always). */
const validityPolicy: ValidityPolicy = {
  isPlayable: (m: BundleManifest, now: Date) => {
    const until = (m as { offlineValidUntil?: string | null }).offlineValidUntil;
    return until && Date.parse(until) < now.getTime() ? { ok: false, reason: 'expired' } : { ok: true };
  },
};


export function ShellApp({ config, host }: { config: VerticalConfig; host: ShellHost }) {
  const scheme = useColorScheme();
  const themes = useMemo(() => readerThemes(config), [config]);
  const consumer = host.platform === 'web' ? config.consumer : undefined;
  const theme = !consumer && scheme === 'dark' ? themes.dark : themes.light;
  const history = useMemo(() => host.history ?? (Platform.OS === 'web' && typeof window !== 'undefined' ? browserHistory() : memoryHistory('/')), [host.history]);
  const deviceIdRef = useRef<string | null>(null);
  const deviceName = useCallback(async () => {
    deviceIdRef.current ??= (await host.kv.get('device')) ?? `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    await host.kv.set('device', deviceIdRef.current);
    return `${host.platform}:${deviceIdRef.current}`;
  }, [host.kv, host.platform]);
  const client = useMemo(() => createAuthClient({
    config: authConfig(config),
    session: guardedSession(host.session),
    trustedDevice: createTrustedDevice(host.kv),
    headers: () => ({ 'X-App-Platform': host.platform, 'X-App-Version': host.appVersion }),
    fetch: host.fetch,
  }), [config, host.session, host.kv, host.platform, host.appVersion, host.fetch]);

  return (
    <AuthProvider client={client} kv={host.kv} deviceName={deviceName}>
      <AuthUiProvider client={client} theme={theme} platform={host.platform === 'web' ? 'web' : host.platform} {...host.authUi}>
        {host.browserHandoff ? (
          <View style={{ flex: 1, backgroundColor: theme.colors.background, padding: 24, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: '100%', maxWidth: 400 }}><ProviderHandoffScreen {...host.browserHandoff} /></View>
          </View>
        ) : <ShellServices config={config} host={host} themes={themes} theme={theme} consumer={consumer} history={history} client={client} />}
      </AuthUiProvider>
    </AuthProvider>
  );
}

type AuthClient = ReturnType<typeof createAuthClient>;

function ShellServices({ config, host, themes, theme, consumer, history, client }: {
  config: VerticalConfig; host: ShellHost; themes: ShellContextValue['themes']; theme: ShellContextValue['theme'];
  consumer: ShellContextValue['consumer']; history: RouteHistory; client: AuthClient;
}) {
  const auth = useAuth();
  const buyerId = auth.status === 'signed-in' ? auth.user?.id : undefined;
  const [purchaseStatus, setPurchaseStatus] = useState<{ userId: number; appKey: string; unlocked: boolean }>();
  useEffect(() => {
    if (host.platform !== 'web' || !consumer || buyerId === undefined) return;
    const controller = new AbortController();
    let refreshing = false;
    const refresh = () => {
      if (document.visibilityState === 'hidden' || refreshing) return;
      refreshing = true;
      void client.request('/api/v1/content/offer/checkout/status', {
        auth: 'required',
        signal: controller.signal,
        parse: (json) => {
          const state = (json as { state?: unknown } | null)?.state;
          if (state !== 'unlocked' && state !== 'pending' && state !== 'none') throw new Error('Invalid purchase status.');
          return state === 'unlocked';
        },
      }).then(unlocked => {
        if (!controller.signal.aborted) setPurchaseStatus({ userId: buyerId, appKey: config.key, unlocked });
      }).catch(() => {
        // Not known to own it: keep the way to buy. The checkout itself refuses an account that does.
        if (!controller.signal.aborted) setPurchaseStatus((known) => known?.userId === buyerId && known.appKey === config.key ? known
          : { userId: buyerId, appKey: config.key, unlocked: false });
      }).finally(() => { refreshing = false; });
    };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) refresh(); };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', restore);
    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', restore);
    };
  }, [buyerId, client, config.key, consumer, host.platform]);
  const consumerShowUpgrade = auth.status === 'signed-out'
    || (auth.status === 'signed-in' && purchaseStatus?.userId === buyerId
      && purchaseStatus?.appKey === config.key && !purchaseStatus.unlocked);
  // The consumer web presentation is served alongside the shared web reader.
  const sharedBrowserReader = host.platform === 'web' && (!!consumer || process.env.EXPO_PUBLIC_CTE_SHARED_WEB_READER === '1');
  const webReader = host.platform === 'web' && consumer ? host.webReader : undefined;
  const nativeHome = host.platform !== 'web' ? config.consumer?.nativeHome : undefined;
  const tabs = useMemo<ShellTab[]>(() => consumer || nativeHome
    ? ['home', ...config.shell.tabs.filter(tab => tab !== 'home')] : config.shell.tabs,
  [consumer, nativeHome, config.shell.tabs]);
  const { route, navigate, back, expectArrival, isStill } = useShellRoute(history, tabs);
  useSignInReturn(config.key, route, sharedBrowserReader);
  // Chunk 9b: the screen and the player come back after the app was backgrounded or its process killed.
  const placeRestore = restoresPlace(config, host.platform);
  useRoutePersistence({ enabled: placeRestore, history, tabs, kv: host.kv, appKey: config.key, launchUrl: host.launchUrl, onRestore: expectArrival, isStill });
  // Back in the app: the account may own more (or less) than when it was left, e.g. an unlock bought on the website.
  const returns = usePhoneReturns(host.platform);
  const signedInRef = useRef(false);
  signedInRef.current = auth.status === 'signed-in';
  const { refreshUser } = auth;
  useEffect(() => { if (returns && signedInRef.current) void refreshUser(); }, [returns, refreshUser]);
  const owned = ownedBy(auth.user);
  const billing = useStoreBilling(client, auth, config.key, host.platform, host.nativeStore, owned, returns);
  const contentAccount = auth.user?.id;
  const billingRevision = billing?.revision;
  // Read access again after a store reconciliation, an account change or a change in what the account owns, on the same route.
  const content = useMemo(() => createContentClient(client.request), [client, contentAccount, billingRevision, owned]);
  const stores = useMemo(() => kvStores(host.kv), [host.kv]);

  // Progress sync (OA-SYNC) when the vertical keeps it on, the account is signed in and the server's module is on.
  const onWebsite = !!webReader;
  const phone = host.platform !== 'web';
  const [syncModule, setSyncModule] = useState(false);
  const [syncAsk, setSyncAsk] = useState(0);
  const syncUnanswered = useRef(false);
  const [syncAnswered, setSyncAnswered] = useState(false);
  const [synced, setSynced] = useState<ProgressSync | null>(null);
  useEffect(() => {
    if (!config.features.progressSync) return;
    let live = true;
    syncUnanswered.current = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    // A page on a website can stay open for hours: one failed answer must not leave its places out of the account.
    const waits = onWebsite ? [1000, 4000, 15000, 60000] : [];
    const ask = () => {
      client.request('/api/app/config', { parse: (j) => !!((j as { data?: { business?: { modules?: Record<string, boolean> } } })?.data?.business?.modules?.progress_sync) })
        .then((on) => { if (live) { setSyncModule(on); setSyncAnswered(true); } }, () => {
          if (!live) return;
          setSyncModule(false);
          syncUnanswered.current = phone;
          const wait = waits.shift();
          if (wait) again = setTimeout(ask, wait); else setSyncAnswered(true);
        });
    };
    ask();
    return () => { live = false; clearTimeout(again); };
  }, [client, config.features.progressSync, onWebsite, phone, syncAsk]);
  const sessionRef = useRef<{ accountId: string; token: string } | null>(null);
  const syncModuleRef = useRef(syncModule);
  syncModuleRef.current = syncModule;
  const [syncSession, setSyncSession] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (auth.status !== 'signed-in' || !auth.user) { sessionRef.current = null; setSyncSession(null); return; }
    void client.session.get().then((token) => {
      if (!live) return;
      sessionRef.current = token ? { accountId: String(auth.user!.id), token } : null;
      setSyncSession(token ? String(auth.user!.id) : null);
    });
    return () => { live = false; };
  }, [auth.status, auth.user, client]);
  // A phone knows whose places these are before the server has confirmed the session: the account last signed in here.
  const [expectedOwner, setExpectedOwner] = useState<string | null>(null);
  useEffect(() => {
    if (!phone) return;
    let live = true;
    void client.session.get().then((token) => token ? lastUserId(host.kv) : null)
      .then((id) => { if (live) setExpectedOwner(id); }).catch(() => {});
    return () => { live = false; };
  }, [client, host.kv, phone]);
  const owner = auth.status === 'signed-in' ? String(contentAccount) : auth.status === 'restoring' && phone ? expectedOwner ?? undefined : undefined;
  const ownerKnown = auth.status === 'signed-out' || (owner !== undefined && (phone || syncSession === owner));
  const syncStore = useMemo(() => {
    if (!ownerKnown) return null;
    if (!config.features.courses && (!config.features.progressSync || (!owner && !phone))) return null;
    return new ProgressSync({
      localOwner: owner,
      ...(phone ? { earlier: (kind, key) => earlierPlace(host.kv, kind, key) } : {}),
      awaitAccount: onWebsite && !!owner,
      kv: { get: (k) => host.kv.get(`sync:${k}`), set: (k, v) => host.kv.set(`sync:${k}`, v) },
      transport: httpProgressTransport({ baseUrl: config.content.apiBase, appKey: config.key,
        session: () => syncModuleRef.current && owner === sessionRef.current?.accountId ? sessionRef.current : null, fetch: host.fetch }),
    });
  }, [owner, ownerKnown, config.features.courses, config.features.progressSync, phone, host.kv, host.fetch, config.content.apiBase, config.key, onWebsite]);
  // On a phone the account's own store keeps the places from the first page on, whatever the server said or failed to say
  // at launch: they are sent once it answers.
  // A phone's guest keeps places in the device's store, which joins the account at sign-in.
  const progressSync = config.features.progressSync && (phone || (syncModule && syncSession === String(contentAccount))) ? syncStore : null;
  const { positionStore, progressStore } = phone && config.features.progressSync && !progressSync ? nobodysPlaces : stores;
  // The website asks an account for its places again until it answers; books open after the second try (saves then wait).
  usePendingLibrary(progressSync, host.kv);
  useEffect(() => {
    if (!progressSync) return;
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const waits = onWebsite ? [1000, 4000, 15000, 60000] : [];
    const first = async () => {
      const { ok } = await progressSync.sync();
      if (!live || !onWebsite) return;
      if (ok || waits.length < 4) setSynced(progressSync);
      const wait = ok ? undefined : waits.shift() ?? 60000;
      if (wait) again = setTimeout(() => { void first(); }, wait);
    };
    void first();
    const connectivity = host.connectivity ?? createConnectivity();
    let wasOnline = true;
    const connection = connectivity.subscribe(({ online }) => {
      if (online && syncUnanswered.current) setSyncAsk((n) => n + 1);
      if (online && !wasOnline) void progressSync.flush();
      wasOnline = online;
    });
    const screen = AppState.addEventListener('change', (state) => {
      if (state === 'active' && syncUnanswered.current) setSyncAsk((n) => n + 1);
      void progressSync.flush();
    });
    return () => { live = false; clearTimeout(again); connection(); screen.remove(); };
  }, [progressSync, syncModule, syncSession, host.connectivity, onWebsite]);
  const accountPlaces = useAccountPlaces(onWebsite && config.features.progressSync, auth.status, contentAccount,
    syncAnswered && (!syncModule || (!!progressSync && synced === progressSync)));

  // Offers: the server's blocks, remembered from every answer, shown when the reader, the player or a page asks.
  const offersRef = useRef<Offers>({});
  const [offer, setOffer] = useState<{ block: OfferBlock | null; key: string | null } | null>(null);
  const rememberOffers = useCallback((o: Offers) => { offersRef.current = { ...offersRef.current, ...o }; }, []);
  const offerFor = useCallback((key: string | null) => (key ? offersRef.current[key] ?? null : null), []);
  const unlock = useCallback((intent: UnlockIntent) => webReader!.unlock({ path: history.current(), intent }), [webReader, history]);
  const showOffer = useCallback((key: string | null, reason?: UnlockIntent) => {
    if (webReader && reason) unlock(reason);
    else setOffer({ key, block: key ? offersRef.current[key] ?? null : null });
  }, [webReader, unlock]);
  const [offerPage, setOfferPage] = useState(false);
  const closeOffer = useCallback(() => setOffer(null), []);
  const purchase = webReader ? (_offer: OfferBlock, reason: UnlockIntent = 'listen') => unlock(reason) : sells(config) && host.purchase ? host.purchase : null;
  const authReady = useAuthSettled(auth.status);
  const contentRef = useRef(content);
  contentRef.current = content;
  const playerRestore = useMemo(() => placeRestore ? {
    nowPlayingStore: kvNowPlayingStore(host.kv, nowPlayingStorageKey(config.key)),
    restore: shellPlaylistRestore({ content: () => contentRef.current, rememberOffers, ready: authReady }),
  } : null, [placeRestore, host.kv, config.key, rememberOffers, authReady]);

  const value: ShellContextValue = {
    config, themes, theme, content, route, browseVisit: history.browseVisit?.(), consumer, consumerShowUpgrade, sharedBrowserReader, webReader,
    hostPlatform: host.platform, tabs,
    consumerArtwork: host.consumerArtwork, navigate, back, kv: host.kv,
    settingsStore: stores.settingsStore, positionStore,
    progressSync, accountPlaces, courseProgress: config.features.courses ? syncStore : null,
    rememberOffers, showOffer, closeOffer, offerPage, setOfferPage, accountSync: syncModule, offerFor, purchase, billing, hostComponent: host.hostComponent, insets: host.insets ?? { top: 0, bottom: 0 },
  };
  const requestHeaders = useCallback(async () => {
    const token = await client.session.get();
    return { 'X-App': config.key, Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  }, [client, config.key]);

  // Continuous playback (Chunk 9) hands the player its host hooks through this bridge; none = the player as before.
  const [playerHooks, setPlayerHooks] = useState<PlayerHostHooks | null>(null);
  const player = (
    <PlayerWithDownloads theme={theme} progressSync={progressSync} progressStore={progressStore} engineFactory={host.engineFactory}
      onOfferRequired={(key) => showOffer(key)} nowPlayingStore={playerRestore?.nowPlayingStore} restore={playerRestore?.restore} hooks={playerHooks}>
      <PlayerHostBridge.Provider value={setPlayerHooks}>
        <ShellBody><OfferSheet offer={offer} onClose={closeOffer} /></ShellBody>
      </PlayerHostBridge.Provider>
    </PlayerWithDownloads>
  );
  return (
    <ShellContext.Provider value={value}>
      {config.features.downloads ? (
        <DownloadsProvider theme={theme} validityPolicy={validityPolicy} storage={host.downloadsStorage} connectivity={host.connectivity} requestHeaders={requestHeaders}
          fetchManifest={(id) => { const [w, e] = id.split('~'); return content.manifest(w, e); }}>
          {player}
        </DownloadsProvider>
      ) : player}
    </ShellContext.Provider>
  );
}

function PlayerWithDownloads({ children, theme, progressSync, progressStore, engineFactory, onOfferRequired, nowPlayingStore, restore, hooks }: {
  children: ReactNode; theme: ShellContextValue['theme']; progressSync: ProgressSync | null; progressStore: ProgressStore;
  engineFactory?: () => AudioEngine; onOfferRequired(key: string | null): void;
  nowPlayingStore?: NowPlayingStore; restore?: (record: NowPlayingRecord) => Promise<Playlist | null>;
  hooks: PlayerHostHooks | null;
}) {
  const d = useDownloadsOptional();
  return (
    <PlayerProvider theme={theme} progressSync={progressSync} progressStore={progressSync ? undefined : progressStore} engineFactory={engineFactory}
      resolveSource={d ? d.resolveLocal : undefined} onOfferRequired={(key) => onOfferRequired(key)} nowPlayingStore={nowPlayingStore} restore={restore}
      {...(hooks ? {
        onSkipNext: hooks.onSkipNext, onSkipPrevious: hooks.onSkipPrevious, onTrackEnd: hooks.onTrackEnd,
        remainingLabel: hooks.remainingLabel, notice: hooks.notice,
        ...(hooks.artworkFallbackUrl ? { artworkFallbackUrl: hooks.artworkFallbackUrl } : {}),
      } : {})}>
      {children}
    </PlayerProvider>
  );
}

function ShellBody({ children }: { children: ReactNode }) {
  const s = useShell();
  const appReader = s.hostPlatform !== 'web' || !!s.webReader;
  const nativeHome = appReader ? s.config.consumer?.nativeHome : undefined;
  const navigator = appReader ? s.config.consumer?.navigator : undefined;
  if (!nativeHome && !navigator?.enabled) return <><ShellLayout />{children}</>;
  return <NavigatorProvider navigator={navigator}>
    <NativeListeningPreferencesProvider enabled={!!nativeHome?.summaryListening} appKey={s.config.key} kv={s.kv}>
      <NativeCanonPlaybackProvider enabled={!!nativeHome?.summaryListening}>
        <ContinuousPlaybackProvider>
          <ListenResumeProvider>
            <NativeNavigationMenu><ShellLayout /></NativeNavigationMenu>
            {children}
          </ListenResumeProvider>
        </ContinuousPlaybackProvider>
      </NativeCanonPlaybackProvider>
    </NativeListeningPreferencesProvider>
  </NavigatorProvider>;
}

// Account changes and local midnight invalidate previously issued daily grants.
function PlaybackBoundary({ today }: { today: string }) {
  const player = usePlayerOptional();
  const { user } = useAuth();
  const previous = useRef({ account: user?.id, today });
  useEffect(() => {
    const before = previous.current;
    previous.current = { account: user?.id, today };
    const ref = player?.playlist?.ref;
    if (!player?.playlist) return;
    const daily = ref?.kind === 'document' && (ref.docKind === 'learning' || ref.docKind === 'devotional');
    if ((before.account !== undefined && before.account !== user?.id) || (daily && before.today !== today)) {
      void player.close();
    }
  }, [today, user?.id, player]);
  return null;
}

/** Counts a signed-in account being left (sign-out, another account): what that account had open is not shown to the next. */
/** How long a website's book waits for the account's place before it opens without it. */
const ACCOUNT_PLACES_LIMIT_MS = 8000;

/**
 * On a website the reader is there before the account has answered. A page turned then would count as newer than the place the
 * account holds, and replace it: so a book waits until that place is here, the check failed, or the limit has passed.
 */
function useAccountPlaces(on: boolean, status: 'restoring' | 'signed-out' | 'signed-in', id: number | undefined, answered: boolean): boolean {
  const account = status === 'restoring' ? null : status === 'signed-out' ? 'guest' : String(id);
  const [settled, setSettled] = useState<string | null>(null);
  const [late, setLate] = useState(false);
  const ready = !on || late || account === 'guest' || (account !== null && (answered || settled === account));
  useEffect(() => { if (answered && account) setSettled(account); }, [answered, account]);
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setLate(true), ACCOUNT_PLACES_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  return ready;
}

function useAccountVisit(): number {
  const { user } = useAuth();
  const seen = useRef<{ id: number | null; visit: number }>({ id: null, visit: 0 });
  const id = user?.id ?? null;
  if (seen.current.id !== id) seen.current = { id, visit: seen.current.visit + (seen.current.id === null ? 0 : 1) };
  return seen.current.visit;
}

function ShellLayout() {
  const s = useShell();
  const web = !!s.webReader;
  const player = usePlayerOptional();
  const account = useAccountVisit();
  // On a website a recording can wait for the first tap: its page has the one Play button, so the strip comes with the sound.
  const heard = useRef(false);
  if (player?.playing) heard.current = true;
  const strip = !web || heard.current || player?.error === AUDIO_START_ERROR;
  const menu = useNavigationMenu();
  const canonPlayback = useNativeCanonPlayback();
  // The tree navigator replaces the Canon list and the player's chapter list once the tree loaded.
  const nav = useNavigator();
  const treeMenu = !!nav?.active;
  const continuous = useContinuousPlayback();
  // The reader-player screen (Chunk 9): the reader with the player docked under it, clear of the gesture bar.
  const readerPlayer = treeMenu && !!nav?.config.readerPlayer;
  // Chunk 9c: an app with the navigator block (even before `/toc` answers) always shows a way to start audio.
  const listenEverywhere = !!nav;
  const c = s.theme.colors;
  const today = useLocalDay();
  const r = s.route;
  const reading = r.name === 'read' || r.name === 'document';
  const nativeConsumer = s.hostPlatform !== 'web' ? s.config.consumer : undefined;
  const libraryLabel = nativeConsumer?.nativeHome?.catalogueLabel ?? s.config.copy?.libraryTitle ?? TAB_LABELS.library;
  let screen: ReactNode;
  if (r.name === 'tab') {
    if (s.config.consumer?.formation && r.tab === 'daily')
      screen = <Today day={r.day} archive={r.archive} part={r.part} />;
    else if (nativeConsumer?.formation && r.tab === 'home') screen = <Today home />;
    else if (r.tab === 'home' && s.consumer) screen = <ConsumerHome />;
    else if (r.tab === 'home' && nativeConsumer?.nativeHome) screen = <NativeHomeScreen
      consumer={nativeConsumer}
      Listen={ListenButton}
      presentation={nativeConsumer.nativeHome}
      artwork={s.consumerArtwork ? { uri: s.consumerArtwork } : undefined}
    />;
    else if (r.tab === 'library' && nativeConsumer?.nativeHome) screen = <Page
      testID="shell-screen-library" keyboardShouldPersistTaps="handled" title={libraryLabel}>
      {continuous && nav?.tree ? <Btn label={continuous.loading ? 'Opening recording…' : 'Listen to the Canon'}
        disabled={continuous.loading} onPress={() => { void continuous.play(nav.tree!.root.id, { follow: true }); }} />
        : canonPlayback ? <Btn label={canonPlayback.loading ? 'Opening recording…' : 'Listen to the Canon'}
          disabled={canonPlayback.loading} onPress={() => { void canonPlayback.start(undefined, { follow: true }); }} /> : null}
      {(continuous ? continuous.error : canonPlayback?.error) ? <Text accessibilityLiveRegion="polite" style={{ color: c.text }}>{continuous ? continuous.error : canonPlayback?.error}</Text> : null}
      {treeMenu ? <Btn label="Open the table of contents" onPress={() => menu?.open()} /> : <NativeCatalogueList find={r.find} section={r.section} onChoose={(route) => { Keyboard.dismiss(); s.navigate(route); }}
        onFindChange={(find) => s.navigate({ ...r, find }, { replace: true })}
        onSectionChange={(section) => s.navigate({ ...r, section })} />}
    </Page>;
    else screen = r.tab === 'account' ? <AccountScreen /> : <TabScreen tab={r.tab} />;
  }
  else if (r.name === 'course') screen = <CourseScreen courseId={r.courseId} />;
  else if (r.name === 'collection') screen = <CollectionScreen groupId={r.groupId} />;
  else if (r.name === 'work') screen = <WorkScreen key={`${r.workId}:${r.unit ?? ''}`} workId={r.workId} unit={r.unit} />;
  else if (r.name === 'read') screen = <ReaderScreen key={`${r.workId}:${r.editionId}:${r.unit ?? ''}${web ? `:${account}` : ''}`} workId={r.workId} editionId={r.editionId} at={r.at} unit={r.unit} arrival={r.arrival} />;
  else if (r.name === 'document') screen = <NativeDocumentScreen key={`${r.kind}:${r.id}:${r.kind === 'lesson' ? '' : today}`} route={r} />;
  else if (r.name === 'magicLink') screen = <MagicLinkScreen token={r.token} />;
  else screen = <PasswordSetupRoute token={r.token} email={r.email} />;
  const activeTab = r.name === 'tab' ? r.tab : r.name === 'collection' ? 'library' : null;
  const tabsShown = !(reading || s.consumer || s.tabs.length < 2);
  return (
    <View style={[styles.root, { backgroundColor: c.background }]} testID={`shell-${s.config.key}`}>
      {(nativeConsumer && s.config.key === 'aquinas') || web ? <PlaybackBoundary today={today} /> : null}
      {!reading && s.consumer ? <ConsumerNav /> : null}
      <View style={{ flex: 1 }}>{screen}</View>
      {/* The reader pins its invitation above the text. Keep the mini player below. */}
      {reading && (readerPlayer || listenEverywhere) ? <View style={{ paddingBottom: s.insets.bottom, backgroundColor: c.surface }} testID="reader-player-dock" {...(web ? { role: 'region' as const, 'aria-label': 'Player' } : {})}>
        {!strip ? null : readerPlayer ? <MiniPlayer theme={s.theme} {...(web ? { browser: true } : {})} listeningControls showSkipForward showChapters={false} />
          : <MiniPlayer theme={s.theme} {...(web ? { browser: true } : {})} listeningControls {...(treeMenu ? { showChapters: false, showSkipForward: !!continuous } : {})} />}
        {(r.name === 'read' && s.config.key === 'ethiopiancanon') || (s.config.key === 'aquinas' && (web || s.hostPlatform !== 'web')) || s.offerPage ? null : <ListenDock />}
      </View> : <>
        <MiniPlayer theme={s.theme} {...(web ? { browser: true } : {})} listeningControls={reading} {...(treeMenu ? { showChapters: false, showSkipForward: !!continuous } : {})} />
        {/* The website's own pages keep their look: audio shows there only once something plays. */}
        {web ? null : <ListenDock />}
      </>}
      {continuous ? <NavigatorSummaryTip bottom={s.insets.bottom + MINI_PLAYER_HEIGHT + 8 + (tabsShown ? TAB_BAR_HEIGHT : 0)} /> : null}
      {!tabsShown ? null : (
        <View style={[styles.tabs, { borderTopColor: c.border, backgroundColor: c.surface, paddingBottom: s.insets.bottom }]} testID="shell-tabs" accessibilityRole="tablist">
          {s.tabs.filter(t => !(nativeConsumer && s.config.key === 'aquinas' && t === 'daily')).map((t) => (
            <Pressable key={t} testID={`shell-tab-${t}`} accessibilityRole="tab" accessibilityState={{ selected: activeTab === t }}
              onPress={() => s.navigate({ name: 'tab', tab: t })} style={styles.tab}>
              <Text style={{ color: activeTab === t ? c.accent : c.muted, fontFamily: s.theme.fonts.sans, fontSize: 13, fontWeight: activeTab === t ? '700' : '500' }}>{t === 'library' ? libraryLabel : nativeConsumer && s.config.key === 'aquinas' && t === 'home' ? 'Today' : TAB_LABELS[t]}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <ReaderDialog active={web && !!player?.expanded && !!player.playlist} title="Player" returnTo="mini-expand" onClose={() => player?.setExpanded(false)}>
        <FullPlayerSheet theme={s.theme} insets={s.insets} onOpenNavigation={menu ? () => menu.open() : undefined} {...(treeMenu ? { showChapters: false } : {})} {...(web ? { browser: true } : {})} />
      </ReaderDialog>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabs: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12 },
});

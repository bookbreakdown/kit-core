import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProgressSync, chapterFromBlocks, httpProgressTransport, type BookDocument, type Playlist, type ReadingPosition } from '@libraryofages/kit-core';
import { HtmlAudioEngine, PlayerProvider, createEngine, usePlayer } from '@libraryofages/player';
import { Reader } from '@libraryofages/reader';
import { assetUri } from '../demoInfra';
import { makeSettingsStore } from '../stores';
import { READER_THEMES } from '../themes';

/**
 * Progress sync demo (OA-SYNC): sign in to a DEV account server, read Genesis 1–5 (real Brenton text) in the shared
 * reader and play a two-track playlist, both with the progress-sync flag on. Two browsers signed in to one account
 * share the reading place (by anchor) and the listening place. Never points at production.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const GENESIS = require('../../assets/fixtures/ec-v1-brenton-genesis-1-5.json') as { chapters: Array<{ chapter: number; chapter_label: string; verses: Array<{ anchor: string; display_number: string; text: string }> }> };
const API = process.env.EXPO_PUBLIC_SYNC_API_BASE || 'http://127.0.0.1:8131';
const APP_KEY = 'ethiopiancanon';
const BOOK_ID = 'ec-genesis';
const PLAYLIST_ID = 'ec-genesis:narration';
const SESSION_KEY = 'sync-demo:session';

type Session = { accountId: string; token: string };
const ls = (): Storage | null => (Platform.OS === 'web' && typeof window !== 'undefined' ? window.localStorage : null);
const memory = new Map<string, string>();
const kv = { get: async (k: string) => ls()?.getItem(`sync-demo:${k}`) ?? memory.get(k) ?? null, set: async (k: string, v: string) => { const s = ls(); if (s) s.setItem(`sync-demo:${k}`, v); else memory.set(k, v); } };
const readSession = (): Session | null => { try { const raw = ls()?.getItem(SESSION_KEY); return raw ? (JSON.parse(raw) as Session) : null; } catch { return null; } };

const document: BookDocument = {
  title: 'Genesis', finishChapterIndex: null, revisionId: 'ec:v1-brenton:gen',
  chapters: GENESIS.chapters.map((c, i) => chapterFromBlocks(i, c.chapter_label, [{ markdown: `### ${c.chapter_label}`, path: String(c.chapter) }, ...c.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number }))])),
};

function engineFactory() {
  return Platform.OS === 'web' ? new HtmlAudioEngine(() => { const a = new Audio(); (window as unknown as { __syncAudio?: HTMLAudioElement }).__syncAudio = a; return a; }) : createEngine();
}

function Listening({ playlist }: { playlist: Playlist }) {
  const p = usePlayer();
  return (
    <View style={styles.row}>
      <Btn testID="sync-load" label="Load narration" onPress={() => { void p.load(playlist); }} />
      <Btn testID="sync-play" label="Play" onPress={p.play} />
      <Btn testID="sync-pause" label="Pause" onPress={p.pause} />
      <Btn testID="sync-track2" label="Track 2" onPress={() => p.goTo(1)} />
      <Text testID="sync-listening" style={styles.mono}>{p.loaded ? `${p.index}:${p.positionSeconds.toFixed(1)}` : '-'}</Text>
    </View>
  );
}

export function SyncDemoScreen() {
  const insets = useSafeAreaInsets();
  const [session, setSession] = useState<Session | null>(readSession);
  const sessionRef = useRef(session); sessionRef.current = session;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [place, setPlace] = useState<ReadingPosition | null>(null);
  const [tones, setTones] = useState<{ a: string; b: string } | null>(null);
  const settingsStore = useMemo(() => makeSettingsStore('sync-demo'), []);
  const sync = useMemo(() => new ProgressSync({
    kv,
    transport: httpProgressTransport({ baseUrl: API, appKey: APP_KEY, session: () => sessionRef.current }),
    onError: (e) => setMessage(`Sync: ${e instanceof Error ? e.message : String(e)}`),
  }), []);

  useEffect(() => { Promise.all([assetUri('audio/tone-a.mp3'), assetUri('audio/tone-b.mp3')]).then(([a, b]) => setTones({ a, b })).catch(() => {}); }, []);
  // A real host calls sync() when the app comes back to the front and on reconnect.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const on = () => { void sync.sync(); };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [sync]);

  const playlist = useMemo<Playlist | null>(() => tones ? { id: PLAYLIST_ID, title: 'Genesis (narration)', finishTrackIndex: 1, tracks: [
    { id: 'g1', index: 0, title: 'Part 1', source: { kind: 'url', url: tones.a }, durationSeconds: 5, backMatter: false },
    { id: 'g2', index: 1, title: 'Part 2', source: { kind: 'url', url: tones.b }, durationSeconds: 5, backMatter: false },
  ] } : null, [tones]);

  if (/cleartexteditions\.com/.test(API)) return <Text style={styles.mono}>Refusing to run against production.</Text>;

  const signIn = async () => {
    setMessage('');
    const res = await fetch(`${API}/api/login`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-App': APP_KEY },
      body: JSON.stringify({ email, password, device_name: `android:playground-${Math.random().toString(36).slice(2, 12)}` }) });
    const json = await res.json().catch(() => null) as { token?: string; user?: { id: number }; message?: string } | null;
    if (!res.ok || !json?.token || !json.user) { setMessage(json?.message ?? `Sign-in failed (HTTP ${res.status})`); return; }
    const s = { accountId: String(json.user.id), token: json.token };
    ls()?.setItem(SESSION_KEY, JSON.stringify(s));
    setSession(s);
    await sync.sync();
  };

  if (!session) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + 12 }]} testID="sync-demo-signin">
        <Text style={styles.heading}>Sign in to sync</Text>
        <TextInput testID="sync-email" style={styles.input} placeholder="Email" value={email} onChangeText={setEmail} autoCapitalize="none" />
        <TextInput testID="sync-password" style={styles.input} placeholder="Password" value={password} onChangeText={setPassword} secureTextEntry />
        <Btn testID="sync-signin" label="Sign in" onPress={() => { void signIn(); }} />
        <Text testID="sync-message" style={styles.mono}>{message}</Text>
      </View>
    );
  }
  return (
    <PlayerProvider theme={READER_THEMES.light} progressSync={sync} engineFactory={engineFactory}>
      <View style={[styles.container, { paddingTop: insets.top }]} testID="sync-demo">
        <View style={styles.bar}>
          <Text testID="sync-account" style={styles.mono}>account {session.accountId}</Text>
          <Text testID="sync-place" style={styles.mono}>{place?.anchor ? `at ${place.anchor.path}` : place ? `ch ${place.chapterIndex}` : '-'}</Text>
          <Text testID="sync-message" style={styles.mono}>{message}</Text>
        </View>
        {playlist ? <Listening playlist={playlist} /> : null}
        <View style={{ flex: 1 }}>
          <Reader bookId={BOOK_ID} document={document} themes={READER_THEMES} progressSync={sync} settingsStore={settingsStore} title="Genesis" onPositionChange={setPlace} />
        </View>
      </View>
    </PlayerProvider>
  );
}

function Btn({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return <Pressable onPress={onPress} testID={testID} accessibilityRole="button" style={styles.btn}><Text style={styles.btnText}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fffdf7' },
  heading: { fontSize: 20, fontWeight: '600', margin: 12 },
  input: { borderWidth: 1, borderColor: '#d9d4c7', margin: 12, padding: 8, fontSize: 16 },
  bar: { flexDirection: 'row', gap: 12, paddingHorizontal: 8, paddingVertical: 4, flexWrap: 'wrap' },
  row: { flexDirection: 'row', gap: 6, paddingHorizontal: 8, paddingVertical: 4, alignItems: 'center', flexWrap: 'wrap' },
  btn: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#b45309', borderRadius: 6, marginHorizontal: 12, alignSelf: 'flex-start' },
  btnText: { color: '#ffffff', fontSize: 13 },
  mono: { fontFamily: 'monospace', fontSize: 12, color: '#1f1f1f' },
});

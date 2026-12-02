import { useEffect } from 'react';
import { Text } from 'react-native';
import type { AudioEngine, EngineEventName, EngineEvents, EngineState } from '@libraryofages/player';
import type { Track } from '@libraryofages/kit-core';
import type { HostCommand, HostMessage, PageHostHandle, PageHostProps } from '@libraryofages/reader';
import type { RequestFn } from '../content';

/** The captured dev-API answers (content API G4, guest; Genesis is free): EC Genesis in Brenton, chapters 1–2. */
const W = '/api/v1/content/works/bk_genesis/editions/ed_v1-brenton';
export const EC_ANSWERS: Record<string, unknown> = {
  '/api/v1/content/catalogue': require('./fixtures/ec-catalogue.json'),
  '/api/v1/content/works/bk_genesis': require('./fixtures/ec-work-genesis.json'),
  [`${W}/document`]: require('./fixtures/ec-genesis-brenton-document-ch1-2.json'),
  [`${W}/annotations`]: require('./fixtures/ec-genesis-brenton-annotations-ch1-2.json'),
  [`${W}/audio`]: require('./fixtures/ec-genesis-brenton-audio-ch1-2.json'),
  [`${W}/timing?track=0`]: require('./fixtures/ec-genesis-brenton-timing-ch1.json'),
};
export const AQ_ANSWERS: Record<string, unknown> = {
  '/api/v1/content/catalogue': require('./fixtures/aq-catalogue.json'),
  '/api/v1/content/works/bk_summa-theologiae': require('./fixtures/aq-work-summa.json'),
};

export function fixtureRequest(answers: Record<string, unknown>, asked: string[] = []): RequestFn {
  return async (path, { parse }) => {
    asked.push(path);
    if (!(path in answers)) throw new Error(`HTTP 404 ${path}`);
    return parse(answers[path], path);
  };
}

/** A fetch over the same answers (what the auth client's request calls), recording URL and headers. Anything else is the server's 404. */
export function fixtureFetch(answers: Record<string, unknown>, calls: Array<{ url: string; headers: Record<string, string> }> = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const hit = path in answers;
    const body = hit ? answers[path] : { message: path.startsWith('/api/v1/content/daily') ? "Today's reading is not served yet." : 'Not found.' };
    return { ok: hit, status: hit ? 200 : 404, text: async () => JSON.stringify(body), json: async () => body } as unknown as Response;
  }) as typeof fetch;
}

class Emitter { private h = new Map<string, Set<(p: unknown) => void>>(); on(e: string, f: (p: unknown) => void) { if (!this.h.has(e)) this.h.set(e, new Set()); this.h.get(e)!.add(f); return () => { this.h.get(e)!.delete(f); }; } emit(e: string, p: unknown) { this.h.get(e)?.forEach((f) => f(p)); } }
export class FakeEngine implements AudioEngine {
  tracks: Track[] = [];
  st: EngineState = { index: 0, positionSeconds: 0, durationSeconds: 234, playing: false, rate: 1 };
  loads: Array<{ ids: string[]; index: number; position: number }> = [];
  readonly em = new Emitter();
  async setup() {}
  async load(tracks: Track[], index: number, position: number) { this.tracks = tracks; this.loads.push({ ids: tracks.map((t) => t.id), index, position }); this.st = { ...this.st, index, positionSeconds: position }; this.emit(); }
  async play() { this.st.playing = true; this.emit(); }
  async pause() { this.st.playing = false; this.emit(); }
  async seekTo(s: number) { this.st.positionSeconds = s; this.emit(); }
  async skipTo(i: number, p = 0) { this.st.index = i; this.st.positionSeconds = p; this.emit(); }
  async setRate(r: number) { this.st.rate = r; this.emit(); }
  async setVolume() {}
  setAutoAdvance() {}
  state() { return { ...this.st }; }
  on<E extends EngineEventName>(e: E, h: (p: EngineEvents[E]) => void) { return this.em.on(e, h as (p: unknown) => void); }
  destroy() {}
  emit() { this.em.emit('progress', this.state()); }
}

/** The page host the reader talks to (iframe on the web, WebView on a phone), faked: it records the reader's commands. */
export const hostApi: { onMessage: ((m: HostMessage) => void) | null; sent: HostCommand[]; html: string } = { onMessage: null, sent: [], html: '' };
export function FakeHost({ onMessage, hostRef, html }: PageHostProps) {
  hostApi.onMessage = onMessage;
  hostApi.html = html;
  useEffect(() => {
    const handle: PageHostHandle = { send: (cmd) => { hostApi.sent.push(cmd as HostCommand); } };
    hostRef?.(handle);
    return () => { hostRef?.(null); };
  }, [hostRef]);
  return <Text testID="fake-host">host</Text>;
}

export function memoryKv() {
  const m = new Map<string, string>();
  return { map: m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, del: async (k: string) => { m.delete(k); } };
}

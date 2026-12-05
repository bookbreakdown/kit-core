import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import type { BundleManifest, ValidityPolicy } from '@libraryofages/kit-core';
import { createHash } from 'node:crypto';
import type { ConnectionState, Connectivity } from '../connectivity/Connectivity';
import { DownloadsProvider, useDownloads } from '../DownloadsProvider';
import { IndexedDbStorage } from '../storage/IndexedDbStorage';
import type { DownloadsContextValue } from '../types';

// --- fixtures -------------------------------------------------------------------------
const bodies = new Map<string, Uint8Array>();
const bytesOf = (seed: number, size: number) => { const b = new Uint8Array(size); for (let i = 0; i < size; i += 1) b[i] = (i * seed + 3) & 0xff; return b; };
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
bodies.set('cdn://text.md', new TextEncoder().encode('# Book\n\n' + 'word '.repeat(2000)));
bodies.set('cdn://ch1.mp3', bytesOf(5, 300_000));
bodies.set('cdn://ch2.mp3', bytesOf(7, 300_000));
bodies.set('cdn://ch3.mp3', bytesOf(9, 300_000));

const manifest = (): BundleManifest & { content: NonNullable<BundleManifest['content']> } => ({
  id: 'book', title: 'Book',
  content: { url: 'cdn://text.md', byteSize: bodies.get('cdn://text.md')!.length, sha256: sha(bodies.get('cdn://text.md')!), wordCount: 2001 },
  cover: null,
  voices: [{ voice: 'v', label: 'V', chapters: [1, 2, 3].map((n) => ({ chapterNumber: n, title: `Ch ${n}`, url: `cdn://ch${n}.mp3`, byteSize: 300_000, sha256: sha(bodies.get(`cdn://ch${n}.mp3`)!), durationSeconds: 5, backMatter: false })) }],
  gated: true, offlineValidUntil: '2099-01-01T00:00:00Z', finishChapterIndex: 0,
});

let inFlight = 0; let maxInFlight = 0; const fetched: string[] = []; const stalls = new Map<string, Promise<void>>();
const origFetch = global.fetch;
beforeAll(() => {
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const data = bodies.get(url);
    if (!data) return new Response(null, { status: 404 });
    fetched.push(url);
    inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(c) {
        if (init?.signal?.aborted) { inFlight -= 1; c.error(new DOMException('aborted', 'AbortError')); return; }
        const stall = stalls.get(url);
        if (stall && offset >= data.length / 2) await stall;
        if (offset >= data.length) { inFlight -= 1; c.close(); return; }
        c.enqueue(data.subarray(offset, offset + 50_000)); offset += 50_000;
        await new Promise((r) => setTimeout(r, 1));
      },
      cancel() { inFlight -= 1; },
    });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
});
afterAll(() => { global.fetch = origFetch; });

class FakeConnectivity implements Connectivity {
  state: ConnectionState = { online: true, type: 'wifi' };
  handlers = new Set<(s: ConnectionState) => void>();
  async current() { return this.state; }
  subscribe(h: (s: ConnectionState) => void) { this.handlers.add(h); return () => { this.handlers.delete(h); }; }
  set(s: ConnectionState) { this.state = s; for (const h of this.handlers) h(s); }
}

let api: DownloadsContextValue | null = null;
function Grab() { const d = useDownloads(); useEffect(() => { api = d; }); return <Text testID="items">{d.list.map((i) => `${i.key}=${i.state}${i.waitingForWifi ? '(wifi)' : ''}`).join(',')}</Text>; }
const theme = { name: 't', colors: { background: 'paper', text: 'ink', muted: 'ash', accent: 'ember', surface: 'card', border: 'line' }, fonts: { serif: 'serif', sans: 'sans' } };
const okPolicy: ValidityPolicy = { isPlayable: () => ({ ok: true }) };

let dbSeq = 0;
const manifestKinds: string[] = [];
function mount(policy: ValidityPolicy = okPolicy, connectivity = new FakeConnectivity(), storage = new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `test-downloads-${++dbSeq}`), fetchManifest: (id: string, kind: 'text' | 'audio') => Promise<BundleManifest> = async (_id, kind) => { manifestKinds.push(kind); return manifest(); }) {
  const utils = render(
    <DownloadsProvider theme={theme} validityPolicy={policy} fetchManifest={fetchManifest} storage={storage} connectivity={connectivity}>
      <Grab />
    </DownloadsProvider>,
  );
  return { ...utils, connectivity, storage };
}
const stateOf = (key: string) => api!.items().find((i) => i.key === key)?.state;
const until = (fn: () => boolean, ms = 8000) => waitFor(() => expect(fn()).toBe(true), { timeout: ms });

beforeEach(() => { api = null; fetched.length = 0; maxInFlight = 0; inFlight = 0; stalls.clear(); });

test('audio downloads persist square cover bytes, resolve them locally after restart; a moved cover link is not an update, new cover bytes are', async () => {
  const square = bytesOf(11, 1200);
  bodies.set('cdn://square.jpg', square);
  bodies.set('cdn://square-v2.jpg', square);
  let selected = 'cdn://square.jpg';
  const getManifest = async () => ({ ...manifest(), cover: { url: 'cdn://portrait.jpg', byteSize: 800, sha256: null }, audioCover: { url: selected, byteSize: square.length, sha256: sha(square) } });
  const first = mount(okPolicy, new FakeConnectivity(), undefined, getManifest);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadAudio('book', 'v'); });
  await until(() => stateOf('audio:book:v') === 'ready');
  expect(fetched).toContain('cdn://square.jpg');
  expect(fetched).not.toContain('cdn://portrait.jpg');
  expect(await first.storage.exists('audio:book:v:cover')).toBe(true);
  expect(await first.storage.size('audio:book:v:cover')).toBe(square.length);
  expect(api!.items()[0].byteSize).toBe(901200);
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://square.jpg' })).toEqual({ kind: 'url', url: 'blob:x' });
  first.unmount();
  const second = mount(okPolicy, new FakeConnectivity(), first.storage, getManifest);
  await until(() => !!api?.ready);
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://square.jpg' })).toEqual({ kind: 'url', url: 'blob:x' });
  selected = 'cdn://square-v2.jpg'; // same bytes, new link (Sentio 505): not an update
  await act(async () => { expect(await api!.checkForUpdates('audio:book:v')).toBe(false); });
  expect(stateOf('audio:book:v')).toBe('ready');
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://square-v2.jpg' })).toEqual({ kind: 'url', url: 'blob:x' });
  const changedCover = bytesOf(13, 1200); bodies.set('cdn://square-v3.jpg', changedCover);
  const base = getManifest;
  second.unmount(); api = null;
  mount(okPolicy, new FakeConnectivity(), first.storage, async () => ({ ...(await base()), audioCover: { url: 'cdn://square-v3.jpg', byteSize: changedCover.length, sha256: sha(changedCover) } }));
  await until(() => !!api?.ready);
  await act(async () => { expect(await api!.checkForUpdates('audio:book:v')).toBe(true); });
  expect(stateOf('audio:book:v')).toBe('update-available');
});

test('text download → ready, resolveLocal returns the local source, readText returns the text', async () => {
  mount();
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadText('book'); });
  await until(() => stateOf('text:book') === 'ready');
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://text.md' })).toEqual({ kind: 'url', url: 'blob:x' });
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://other.md' })).toEqual({ kind: 'url', url: 'cdn://other.md' });
  expect(manifestKinds).toContain('text'); // the host learns which kind is being fetched
  expect((await api!.readText('book'))?.startsWith('# Book')).toBe(true);
  expect(api!.items()[0]).toMatchObject({ byteSize: manifest().content.byteSize, progress: 1, doneCount: 1 });
});

test('audio: chapters complete in order with at most 2 transfers in flight; cancel keeps done files; resume does not re-fetch them', async () => {
  const { storage } = mount();
  await until(() => !!api?.ready);
  let unstall1!: () => void; stalls.set('cdn://ch1.mp3', new Promise<void>((r) => { unstall1 = r; }));
  let unstall2!: () => void; stalls.set('cdn://ch2.mp3', new Promise<void>((r) => { unstall2 = r; }));
  await act(async () => { await api!.downloadAudio('book', 'v'); await api!.downloadText('book'); });
  await until(() => fetched.length >= 2);
  expect(maxInFlight).toBeLessThanOrEqual(2);
  expect(fetched[0]).toBe('cdn://ch1.mp3');
  unstall1();
  await until(() => api!.items().find((i) => i.key === 'audio:book:v')!.doneCount >= 1);
  await until(() => fetched.includes('cdn://ch2.mp3'));
  await act(async () => { await api!.cancel('audio:book:v'); });
  unstall2();
  await until(() => stateOf('audio:book:v') === 'queued');
  const item = api!.items().find((i) => i.key === 'audio:book:v')!;
  expect(item.doneCount).toBe(1);
  expect(await storage.exists('audio:book:v:ch1')).toBe(true);
  expect(await storage.exists('audio:book:v:ch2')).toBe(false);
  const before = fetched.filter((u) => u === 'cdn://ch1.mp3').length;
  await act(async () => { await api!.resume('audio:book:v'); });
  await until(() => stateOf('audio:book:v') === 'ready');
  expect(fetched.filter((u) => u === 'cdn://ch1.mp3').length).toBe(before);
  expect(fetched.filter((u) => u.endsWith('.mp3'))).toEqual(expect.arrayContaining(['cdn://ch2.mp3', 'cdn://ch3.mp3']));
  expect(maxInFlight).toBeLessThanOrEqual(2);
  expect(api!.items().find((i) => i.key === 'audio:book:v')).toMatchObject({ progress: 1, doneCount: 3, byteSize: 900_000 });
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://ch2.mp3' })).toEqual({ kind: 'url', url: 'blob:x' });
  expect(await api!.resolveAudioSource('book', 'v', 2)).toEqual({ kind: 'url', url: 'blob:x' });
  expect(await api!.resolveAudioSource('book', 'v', 99)).toBeNull();
}, 20000);

test('a size mismatch fails with a reason and keeps no bytes; retry re-queues', async () => {
  const bad = async () => { const m = manifest(); m.content.byteSize += 5; return m; };
  const { storage } = mount(okPolicy, new FakeConnectivity(), undefined, bad);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadText('book'); });
  await until(() => stateOf('text:book') === 'failed');
  expect(api!.items()[0].error).toMatch(/size mismatch/);
  expect(await storage.exists('text:book:content')).toBe(false);
  await act(async () => { await api!.retry('text:book'); });
  await until(() => stateOf('text:book') === 'failed');
});

test('audio-only manifest downloads only chapters, plays a local chapter offline and refuses a text download', async () => {
  const audioOnly: BundleManifest = { ...manifest(), content: null };
  const { connectivity } = mount(okPolicy, new FakeConnectivity(), undefined, async () => audioOnly);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadAudio('book', 'v'); });
  await until(() => stateOf('audio:book:v') === 'ready');
  expect(fetched).toEqual(['cdn://ch1.mp3', 'cdn://ch2.mp3', 'cdn://ch3.mp3']);
  expect(api!.items()).toHaveLength(1);
  expect(api!.items()[0]).toMatchObject({ kind: 'audio', fileCount: 3, doneCount: 3 });
  await act(async () => { connectivity.set({ online: false, type: 'none' }); });
  const calls = fetched.length;
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://ch2.mp3' })).toEqual({ kind: 'url', url: 'blob:x' });
  expect(fetched).toHaveLength(calls);
  expect(await api!.readText('book')).toBeNull();
  await expect(api!.downloadText('book')).rejects.toThrow('This title is an audiobook');
  expect(api!.items()).toHaveLength(1);
  expect(await api!.checkForUpdates('audio:book:v')).toBe(false);
});

test('policy verdicts lock and unlock; checkForUpdates flags a changed manifest; remove empties storage', async () => {
  let verdict: ReturnType<ValidityPolicy['isPlayable']> = { ok: true };
  const policyRef: { current: ValidityPolicy } = { current: { isPlayable: () => verdict } };
  const policy: ValidityPolicy = { isPlayable: (m, now) => policyRef.current.isPlayable(m, now) };
  let m = manifest();
  const { storage } = mount(policy, new FakeConnectivity(), undefined, async () => m);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadText('book'); });
  await until(() => stateOf('text:book') === 'ready');
  verdict = { ok: false, reason: 'lapsed' };
  await act(async () => { await api!.refreshValidity(); });
  expect(api!.items()[0]).toMatchObject({ state: 'locked', lockedReason: 'lapsed' });
  verdict = { ok: true };
  await act(async () => { await api!.refreshValidity(); });
  expect(stateOf('text:book')).toBe('ready');
  // the host rewrites the offline window: the policy sees the new manifest at once
  let seen: string | null | undefined;
  const spy: ValidityPolicy = { isPlayable: (m) => { seen = m.offlineValidUntil; return verdict; } };
  policyRef.current = spy;
  await act(async () => { await api!.setOfflineValidUntil('text:book', '2000-01-01T00:00:00Z'); });
  expect(seen).toBe('2000-01-01T00:00:00Z');
  expect(api!.items()[0].validUntil).toBe('2000-01-01T00:00:00Z');
  m = { ...m, content: { ...m.content, sha256: 'deadbeef' } };
  let changed = false;
  await act(async () => { changed = await api!.checkForUpdates('text:book'); });
  expect(changed).toBe(true);
  expect(stateOf('text:book')).toBe('update-available');
  await act(async () => { await api!.remove('text:book'); });
  expect(api!.items()).toHaveLength(0);
  expect(await storage.totalBytes()).toBe(0);
  expect(await storage.listJson('item:')).toHaveLength(0);
});

test('an item locked while queued downloads once the policy allows it again', async () => {
  let verdict: ReturnType<ValidityPolicy['isPlayable']> = { ok: false, reason: 'locked' };
  const policy: ValidityPolicy = { isPlayable: () => verdict };
  mount(policy);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadText('book'); });
  await until(() => stateOf('text:book') === 'locked');
  expect(fetched).toHaveLength(0);
  verdict = { ok: true };
  await act(async () => { await api!.refreshValidity(); });
  await until(() => stateOf('text:book') === 'ready');
  expect(fetched).toContain('cdn://text.md');
});

test('wifiOnly: on cellular audio waits while text proceeds; Wi-Fi returning resumes it', async () => {
  const conn = new FakeConnectivity();
  conn.state = { online: true, type: 'cellular' };
  mount(okPolicy, conn);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadAudio('book', 'v'); await api!.downloadText('book'); });
  await until(() => stateOf('text:book') === 'ready');
  const audio = api!.items().find((i) => i.key === 'audio:book:v')!;
  expect(audio.state).toBe('queued');
  expect(audio.waitingForWifi).toBe(true);
  expect(fetched.some((u) => u.endsWith('.mp3'))).toBe(false);
  await act(async () => { conn.set({ online: true, type: 'wifi' }); });
  await until(() => stateOf('audio:book:v') === 'ready', 15000);
}, 20000);

test('replacement failure and restart preserve verified bytes/parser; retry stages fresh revision atomically', async () => {
 const storage = new IndexedDbStorage({create:()=> 'blob:copy',revoke:()=>{}},undefined,`revision-${++dbSeq}`);
 const old=manifest(); old.gated=false; old.contentRevision='edition-A';old.chapterContract='legacy-h3-v1';
 const bytes=new TextEncoder().encode('## New chapter\n\nRevised prose');bodies.set('cdn://revision-B.md',bytes);
 let next:BundleManifest={...old,contentRevision:'edition-B',chapterContract:'hierarchical-v2',content:{url:'cdn://revision-B.md',byteSize:bytes.length+1,sha256:sha(bytes),wordCount:4}};
 let current=old as BundleManifest;
 const get=async()=>current;
 let view=mount(okPolicy,new FakeConnectivity(),storage,get);
 await until(()=>!!api?.ready);
 await act(async()=>{await api!.downloadText('book');});await until(()=>stateOf('text:book')==='ready');
 const original=await api!.readText('book');
 current=next;
 await act(async()=>{expect(await api!.checkForUpdates('text:book')).toBe(true);await api!.update('text:book');});
 await until(()=>stateOf('text:book')==='failed');
 expect(await api!.readText('book')).toBe(original);expect(api!.manifestFor('book')?.contentRevision).toBe('edition-A');
 view.unmount();api=null;
 view=mount(okPolicy,new FakeConnectivity(),storage,get);await until(()=>!!api?.ready);
 expect(await api!.readText('book')).toBe(original);expect(api!.manifestFor('book')?.chapterContract).toBe('legacy-h3-v1');
 next={...next,content:{...next.content!,byteSize:bytes.length}};current=next;
 await act(async()=>{await api!.retry('text:book');});await until(()=>stateOf('text:book')==='ready');
 expect(await api!.readText('book')).toBe('## New chapter\n\nRevised prose');expect(api!.manifestFor('book')?.contentRevision).toBe('edition-B');
 expect(api!.manifestFor('book')?.chapterContract).toBe('hierarchical-v2');
 view.unmount();api=null;
 view=mount(okPolicy,new FakeConnectivity(),storage,get);await until(()=>!!api?.ready);
 expect(await api!.readText('book')).toContain('Revised prose');expect(api!.manifestFor('book')?.contentRevision).toBe('edition-B');
 view.unmount();
});

test('a refused host position transition can roll back a verified replacement',async()=>{
 const a=manifest();a.gated=false;a.contentRevision='safe-A';a.chapterContract='legacy-h3-v1';
 const bytes=new TextEncoder().encode('Replacement body');bodies.set('cdn://position-B.md',bytes);
 let current:BundleManifest=a;
 const view=mount(okPolicy,new FakeConnectivity(),undefined,async()=>current);await until(()=>!!api?.ready);
 await act(async()=>{await api!.downloadText('book');});await until(()=>stateOf('text:book')==='ready');const old=await api!.readText('book');
 current={...a,contentRevision:'safe-B',chapterContract:'hierarchical-v2',content:{url:'cdn://position-B.md',byteSize:bytes.length,sha256:sha(bytes),wordCount:2}};
 await act(async()=>{await api!.update('text:book');});await until(()=>api!.manifestFor('book')?.contentRevision==='safe-B'&&stateOf('text:book')==='ready');
 await act(async()=>{await api!.restorePrevious('text:book');});
 expect(await api!.readText('book')).toBe(old);expect(api!.manifestFor('book')?.contentRevision).toBe('safe-A');
 view.unmount();
});

test('retained verified editions can be addressed by revision before the host accepts an update',async()=>{
 let selected=manifest();selected.gated=false;selected.contentRevision='A';selected.chapterContract='legacy-h3-v1';
 const view=mount(okPolicy,new FakeConnectivity(),undefined,async()=>selected);await until(()=>!!api?.ready);
 await act(async()=>{await api!.downloadText('book');});await until(()=>stateOf('text:book')==='ready');const original=await api!.readText('book','A');
 const bytes=new TextEncoder().encode('Updated body');bodies.set('cdn://retained-B.md',bytes);
 selected={...selected,contentRevision:'B',content:{url:'cdn://retained-B.md',byteSize:bytes.length,sha256:sha(bytes),wordCount:2}};
 await act(async()=>{await api!.update('text:book');});await until(()=>api!.manifestFor('book')?.contentRevision==='B'&&stateOf('text:book')==='ready');
 expect(api!.manifestFor('book','A')?.chapterContract).toBe('legacy-h3-v1');expect(await api!.readText('book','A')).toBe(original);
 await act(async()=>{await api!.acceptUpdate('text:book');});expect(await api!.readText('book','A')).toBeNull();
 view.unmount();
});

test('private cached bytes and retained copies refuse B/guest, remain stored, and reopen for A',async()=>{
 let owner='user:A';const policy:ValidityPolicy={isPlayable:(m,now)=>!m.gated?{ok:true}:m.offlineOwnerKey===owner&&!!m.offlineValidUntil&&Date.parse(m.offlineValidUntil)>now.getTime()?{ok:true}:{ok:false,reason:'locked'}};
 const m=manifest();m.offlineOwnerKey='user:A';m.offlinePolicyVersion=1;m.voices[0].playlistFingerprint='fp-A';
 const view=mount(policy,new FakeConnectivity(),undefined,async()=>m);await until(()=>!!api?.ready);
 await act(async()=>{await api!.downloadText('book');await api!.downloadAudio('book','v');});await until(()=>stateOf('text:book')==='ready'&&stateOf('audio:book:v')==='ready');
 const original=await api!.readText('book');expect(original).toContain('word');expect(api!.items().find(i=>i.kind==='audio')?.playlistFingerprint).toBe('fp-A');
 owner='user:B';await act(async()=>{await api!.refreshValidity();});expect(stateOf('text:book')).toBe('locked');
 expect(await api!.readText('book')).toBeNull();expect(api!.manifestFor('book')).toBeNull();expect(await api!.resolveAudioSource('book','v',1)).toBeNull();
 expect(await api!.resolveLocal({kind:'url',url:'cdn://ch1.mp3'})).toEqual({kind:'url',url:'cdn://ch1.mp3'});
 owner='guest';expect(await api!.readText('book')).toBeNull();
 owner='user:A';await act(async()=>{await api!.refreshValidity();});expect(await api!.readText('book')).toBe(original);expect(await api!.resolveAudioSource('book','v',1)).not.toBeNull();
 m.offlineValidUntil='2000-01-01';await act(async()=>{await api!.revalidate('text:book');});expect(await api!.readText('book')).toBeNull();
 view.unmount();
});

// --- Sentio 505: downloads are identified by recording identity and version, never by delivery URL -------------------------
const rotated = (tag: string, base = manifest()): BundleManifest => {
  for (const n of [1, 2, 3]) bodies.set(`cdn://${tag}/ch${n}.mp3`, bodies.get(`cdn://ch${n}.mp3`)!);
  bodies.set(`cdn://${tag}/text.md`, bodies.get('cdn://text.md')!);
  return { ...base, content: { ...base.content!, url: `cdn://${tag}/text.md` },
    voices: base.voices.map((v) => ({ ...v, chapters: v.chapters.map((c) => ({ ...c, url: `cdn://${tag}/ch${c.chapterNumber}.mp3` })) })) };
};
const leasePolicy: ValidityPolicy = { isPlayable: (m, now) => (!m.offlineValidUntil || Date.parse(m.offlineValidUntil) > now.getTime() ? { ok: true } : { ok: false, reason: 'expired' }) };

test('URL rotation: an unchanged recording is not an update, is not re-downloaded, and still resolves locally', async () => {
  let current: BundleManifest = manifest();
  mount(okPolicy, new FakeConnectivity(), undefined, async () => current);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadAudio('book', 'v'); });
  await until(() => stateOf('audio:book:v') === 'ready');
  const before = fetched.length;
  current = rotated('r1');
  await act(async () => { expect(await api!.checkForUpdates('audio:book:v')).toBe(false); });
  expect(stateOf('audio:book:v')).toBe('ready');
  await act(async () => { await api!.update('audio:book:v'); }); // an explicit update of the same recordings renews in place
  expect(stateOf('audio:book:v')).toBe('ready');
  expect(fetched.length).toBe(before);
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://r1/ch2.mp3' })).toEqual({ kind: 'url', url: 'blob:x' });
  // a link the store never saw still finds the bytes by recording identity
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://signed/ch2.mp3?sig=x' }, { sha256: current.voices[0].chapters[1].sha256, byteSize: 300_000 })).toEqual({ kind: 'url', url: 'blob:x' });
  expect(await api!.resolveAudioSource('book', 'v', 2)).toEqual({ kind: 'url', url: 'blob:x' });
});

test('URL rotation: offline-access renewal works after the links moved', async () => {
  let current: BundleManifest = { ...manifest(), offlineValidUntil: '2099-01-01T00:00:00Z' };
  mount(leasePolicy, new FakeConnectivity(), undefined, async () => current);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadAudio('book', 'v'); });
  await until(() => stateOf('audio:book:v') === 'ready');
  await act(async () => { await api!.setOfflineValidUntil('audio:book:v', '2000-01-01T00:00:00Z'); });
  expect(api!.items()[0]).toMatchObject({ state: 'locked', lockedReason: 'expired' });
  const before = fetched.length;
  current = { ...rotated('r2'), offlineValidUntil: '2099-06-01T00:00:00Z' };
  let renewed = false;
  await act(async () => { renewed = await api!.revalidate('audio:book:v'); });
  expect(renewed).toBe(true);
  expect(api!.items()[0]).toMatchObject({ state: 'ready', validUntil: '2099-06-01T00:00:00Z' });
  expect(fetched.length).toBe(before);
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://r2/ch1.mp3' })).toEqual({ kind: 'url', url: 'blob:x' });
});

test('a real content change (new bytes) is still an update and does not renew the lease', async () => {
  let current: BundleManifest = manifest();
  mount(okPolicy, new FakeConnectivity(), undefined, async () => current);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadAudio('book', 'v'); });
  await until(() => stateOf('audio:book:v') === 'ready');
  const next = rotated('r3');
  next.voices[0].chapters[1] = { ...next.voices[0].chapters[1], sha256: 'f'.repeat(64) };
  current = next;
  await act(async () => { expect(await api!.revalidate('audio:book:v')).toBe(false); });
  await act(async () => { expect(await api!.checkForUpdates('audio:book:v')).toBe(true); });
  expect(stateOf('audio:book:v')).toBe('update-available');
});

test('a paused download resumes from fresh URLs for the same recordings; done chapters are kept', async () => {
  let current: BundleManifest = manifest();
  mount(okPolicy, new FakeConnectivity(), undefined, async () => current);
  await until(() => !!api?.ready);
  let unstall!: () => void; stalls.set('cdn://ch2.mp3', new Promise<void>((r) => { unstall = r; }));
  await act(async () => { await api!.downloadAudio('book', 'v'); });
  await until(() => api!.items()[0].doneCount >= 1 && fetched.includes('cdn://ch2.mp3'));
  await act(async () => { await api!.pause('audio:book:v'); });
  unstall();
  await until(() => stateOf('audio:book:v') === 'paused');
  // the old links expire while paused
  current = rotated('r4');
  for (const n of [1, 2, 3]) bodies.delete(`cdn://ch${n}.mp3`);
  try {
    await act(async () => { await api!.resume('audio:book:v'); });
    await until(() => stateOf('audio:book:v') === 'ready');
    expect(fetched).toEqual(expect.arrayContaining(['cdn://r4/ch2.mp3', 'cdn://r4/ch3.mp3']));
    expect(fetched).not.toContain('cdn://r4/ch1.mp3');
  } finally {
    for (const n of [1, 2, 3]) bodies.set(`cdn://ch${n}.mp3`, bodies.get(`cdn://r4/ch${n}.mp3`)!);
  }
}, 20000);

test('a link that died after the manifest was fetched is renewed once per file and the download completes', async () => {
  let calls = 0;
  const dead = { ...manifest(), content: { ...manifest().content, url: 'cdn://expired/text.md' } };
  const live = rotated('r5');
  mount(okPolicy, new FakeConnectivity(), undefined, async (_id, _kind) => (++calls === 1 ? dead : live));
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadText('book'); });
  await until(() => stateOf('text:book') === 'ready');
  expect(calls).toBe(2);
  expect(fetched).toContain('cdn://r5/text.md');
});

test('a retry after a failure keeps the chapters already on disk even though every link rotated', async () => {
  const broken = manifest();
  broken.voices[0].chapters[2] = { ...broken.voices[0].chapters[2], url: 'cdn://missing/ch3.mp3' };
  let current: BundleManifest = broken;
  mount(okPolicy, new FakeConnectivity(), undefined, async () => current);
  await until(() => !!api?.ready);
  await act(async () => { await api!.downloadAudio('book', 'v'); });
  await until(() => stateOf('audio:book:v') === 'failed');
  expect(api!.items()[0].doneCount).toBe(2);
  current = rotated('r6');
  await act(async () => { await api!.retry('audio:book:v'); });
  await until(() => stateOf('audio:book:v') === 'ready');
  expect(fetched).toContain('cdn://r6/ch3.mp3');
  expect(fetched).not.toContain('cdn://r6/ch1.mp3');
  expect(fetched).not.toContain('cdn://r6/ch2.mp3');
}, 20000);

test('a stored download from before schema 2 (URL-keyed, unhashed chapter) is upgraded in place without downloading again', async () => {
  const storage = new IndexedDbStorage({ create: () => 'blob:legacy', revoke: () => {} }, undefined, `legacy-${++dbSeq}`);
  const legacy = manifest();
  legacy.voices[0].playlistFingerprint = 'fp-1';
  legacy.voices[0].chapters[0] = { ...legacy.voices[0].chapters[0], sha256: null }; // large audio the server never hashed
  for (const c of legacy.voices[0].chapters) {
    const data = bodies.get(c.url)!;
    await storage.writeStream(`audio:book:v:ch${c.chapterNumber}`, new ReadableStream({ start(ctl) { ctl.enqueue(data); ctl.close(); } }), data.length);
  }
  const oldHash = ['', '', legacy.content!.url].join('|'); // any URL-bearing v1 hash
  await storage.putJson('item:audio:book:v', {
    key: 'audio:book:v', id: 'book', title: 'Book', kind: 'audio', voice: 'v', state: 'ready', error: null, lockedReason: null,
    gated: true, validUntil: legacy.offlineValidUntil, manifestHash: oldHash, manifest: legacy, createdAt: '2026-11-01T00:00:00Z', held: false,
    files: legacy.voices[0].chapters.map((c) => ({ key: `audio:book:v:ch${c.chapterNumber}`, url: c.url, bytes: c.byteSize, sha256: c.sha256, done: true, label: c.title })),
  });
  const next = rotated('r7', legacy);
  next.voices[0].chapters[0] = { ...next.voices[0].chapters[0], sha256: sha(bodies.get('cdn://ch1.mp3')!) }; // now hashed
  let current: BundleManifest = { ...rotated('r7', legacy), offlineValidUntil: '2099-02-01T00:00:00Z' };
  mount(okPolicy, new FakeConnectivity(), storage, async () => current);
  await until(() => !!api?.ready);
  const stored = await storage.getJson<{ schema?: number; manifestHash: string }>('item:audio:book:v');
  expect(stored?.schema).toBe(2);
  expect(stored?.manifestHash).not.toContain('cdn://');
  await act(async () => { expect(await api!.checkForUpdates('audio:book:v')).toBe(false); });
  await act(async () => { expect(await api!.revalidate('audio:book:v')).toBe(true); });
  expect(api!.items()[0]).toMatchObject({ state: 'ready', validUntil: '2099-02-01T00:00:00Z', doneCount: 3 });
  // the server starts hashing the large chapter: the same recording, identity resolved by place, size and fingerprint
  current = { ...next, offlineValidUntil: '2099-03-01T00:00:00Z' };
  await act(async () => { expect(await api!.revalidate('audio:book:v')).toBe(true); });
  await act(async () => { await api!.update('audio:book:v'); });
  expect(fetched).toHaveLength(0);
  expect(await api!.resolveLocal({ kind: 'url', url: 'cdn://r7/ch1.mp3' })).toEqual({ kind: 'url', url: 'blob:legacy' });
});

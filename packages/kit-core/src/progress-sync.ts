/**
 * Progress sync (OA-SYNC, 2026-12-01): reading places, listening places and library membership, kept on the device
 * first and synced to the account server when the reader is signed in. One contract for every app.
 *
 * - Local first: every write lands in the host's key-value store at once; nothing waits for the network.
 * - Last write wins by `updatedAt` (the writer's clock, ms). The server applies the same rule and answers with the winner.
 * - Offline: unsent records stay marked and go on the next `sync()` (the host calls it on reconnect / foreground;
 *   every `load` and a short debounce after every write call it too).
 * - Signed out, records live under the device. On sign-in they are moved into the account and sent (LWW decides). Reading and
 *   listening places first wait for the account's own: the newer one wins, and one further on that lost stays readable on
 *   this device (`earlierPlace`).
 *
 * The kit never knows the server's URL or the token: the host passes a transport (`httpProgressTransport` speaks the
 * account server's `/api/sync/progress`).
 */
import type { Anchor, ListeningPosition, PositionStore, ProgressStore, ReadingPosition } from './types';
import { courseModuleId, type CourseModuleActivity } from './course-progress';

export type SyncKind = 'reading' | 'listening' | 'library' | 'course';
export const SYNC_KINDS: readonly SyncKind[] = ['reading', 'listening', 'library', 'course'];

/** A library entry: the work is on the reader's shelf. Removal is a record whose value is null. */
export interface LibraryEntry { addedAt: number }

export interface SyncValues { reading: ReadingPosition; listening: ListeningPosition; library: LibraryEntry; course: CourseModuleActivity }

export interface SyncRecord<K extends SyncKind = SyncKind> {
  kind: K;
  /** reading: the reader's bookId (work/edition); listening: the playlist id; library: the work id. Opaque, ≤ 160 chars. */
  key: string;
  /** null = removed (a tombstone, so a removal on one device wins over an older add on another). */
  value: SyncValues[K] | null;
  /** ms since epoch, the writer's clock. */
  updatedAt: number;
  /** listening, until it is sent: when the listener was there by this device's clock (`updatedAt` may be later, to follow the record it replaced). */
  reachedAt?: number;
  /** listening, until it is sent: begun with no answer from the account and no place here, so it may move the account's place on but never back. */
  beganWithoutSavedPlace?: true;
  /** listening, until it is sent: `updatedAt` of the account's record this place was reached from. It is newer than that one, whatever the clocks say. */
  follows?: number;
  /** listening, on this device only: it came from the account and nobody has been shown it here, so a recording already playing may move it on but never back. */
  notShownHere?: true;
  /** listening, on this device only: where this device stood when the account's record came. A player still standing there has heard nothing since. */
  stoodAt?: ListeningPosition;
}

export interface SyncRejection { kind: string; key: string; reason: string }

export interface ProgressSyncTransport {
  /** The signed-in account id, or null when signed out (then everything stays on the device). */
  account(): string | null;
  /** Records changed since `cursor` (all records when null), and the cursor to pass next time. */
  pull(cursor: string | null): Promise<{ records: SyncRecord[]; cursor: string | null }>;
  /** Sends records; the server answers with the winning record for each key it accepted and the ones it refused. */
  push(records: SyncRecord[]): Promise<{ records: SyncRecord[]; rejected: SyncRejection[] }>;
}

/** The host's key-value store (same shape as the reader's SettingsStore). */
export interface SyncKeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface ProgressSyncOptions {
  kv: SyncKeyValue;
  transport: ProgressSyncTransport;
  /** Keep local writes with this account if its transport disconnects during a session change. */
  localOwner?: string;
  /**
   * The places the host kept before this store did, under keys that did not say whose they were. Shown to a signed-out
   * reader who has no record of their own, never kept as one: it could be an earlier account's, so it joins no account.
   */
  earlier?: (kind: SyncKind, key: string) => Promise<unknown>;
  /** Defaults to Date.now. */
  now?: () => number;
  /** How long a load waits for the server before answering from the device. Default 2500 ms. */
  loadTimeoutMs?: number;
  /** Debounce before a write is pushed. Default 1500 ms. 0 = push only on sync(). */
  pushDelayMs?: number;
  /**
   * A website opens a book before the account has answered. With this on, a place saved until then waits on the device: when
   * the account answers it counts only if the account holds no place newer than the one this device knew. A newer one the
   * reader has not seen stays, until it is shown. Off: every save counts at once (last write wins).
   */
  awaitAccount?: boolean;
  /** A failed sync (network or server). Never thrown at the reader. */
  onError?: (error: unknown) => void;
}

export type SyncResult = { ok: true; pushed: number; pulled: number } | { ok: false; error: unknown };

/** `known` for a recording started at a chosen point: that choice counts, whatever the account holds. */
const CHOSEN = Number.MAX_SAFE_INTEGER;
/** A place saved before the account's first answer, and when the place this device knew then was written. */
type Waiting = SyncRecord & { known: number };
interface Snapshot { records: Record<string, SyncRecord>; dirty: string[]; cursor: string | null }
/** Places kept beside the records, each under its own key: another tab that writes its records must not erase them. */
interface Beside {
  waiting: Record<string, Waiting>;
  /** Places read signed out, until the account's own are here. */
  guest: Record<string, SyncRecord>;
  /** Places further on that a newer one replaced at sign-in. */
  earlier: Record<string, SyncRecord>;
}

const DEVICE = 'device';
const MAX_KEY = 160;
const storageKey = (owner: string) => `progress-sync:v1:${owner}`;
const recordId = (kind: string, key: string) => `${kind}|${key}`;

export function isSyncKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= MAX_KEY && /^[A-Za-z0-9][A-Za-z0-9._:~\/-]*$/.test(key);
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const intMin0 = (n: unknown): n is number => finite(n) && Number.isInteger(n) && n >= 0;

function parseAnchor(a: unknown): Anchor | null | undefined {
  if (a === null || a === undefined) return a as null | undefined;
  if (typeof a !== 'object') return undefined;
  const { editionRevisionId, path } = a as Record<string, unknown>;
  if (typeof editionRevisionId !== 'string' || !editionRevisionId || editionRevisionId.length > 160) return undefined;
  if (typeof path !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9.:_-]*$/.test(path) || path.length > 64) return undefined;
  return { editionRevisionId, path };
}

/** The value for `kind`, or undefined when it is not a valid one. Applied to everything that arrives from storage or the server. */
export function parseSyncValue<K extends SyncKind>(kind: K, v: unknown): SyncValues[K] | null | undefined {
  if (v === null) return kind === 'course' ? undefined : null;
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (kind === 'reading') {
    if (!intMin0(o.chapterIndex) || !finite(o.offsetPct) || o.offsetPct < 0 || o.offsetPct > 100) return undefined;
    if (!(o.pageIndex === null || o.pageIndex === undefined || intMin0(o.pageIndex))) return undefined;
    const anchor = parseAnchor(o.anchor);
    if (anchor === undefined && o.anchor !== undefined) return undefined;
    const p: ReadingPosition = { chapterIndex: o.chapterIndex, offsetPct: o.offsetPct, pageIndex: (o.pageIndex as number | null | undefined) ?? null };
    if (anchor !== undefined) p.anchor = anchor;
    return p as SyncValues[K];
  }
  if (kind === 'listening') {
    if (!intMin0(o.trackIndex) || !finite(o.positionSeconds) || o.positionSeconds < 0 || !finite(o.rate) || o.rate < 0.5 || o.rate > 3) return undefined;
    return { trackIndex: o.trackIndex, positionSeconds: o.positionSeconds, rate: o.rate } as SyncValues[K];
  }
  if (kind === 'library') {
    if (!finite(o.addedAt) || o.addedAt < 0) return undefined;
    return { addedAt: o.addedAt } as SyncValues[K];
  }
  if (kind === 'course' && typeof o.completed === 'boolean') return { completed: o.completed } as SyncValues[K];
  return undefined;
}

/** A record from storage or the wire, validated; null when anything about it is wrong. */
export function parseSyncRecord(r: unknown): SyncRecord | null {
  if (!r || typeof r !== 'object') return null;
  const { kind, key, value, updatedAt } = r as Record<string, unknown>;
  if (!SYNC_KINDS.includes(kind as SyncKind) || !isSyncKey(key) || !intMin0(updatedAt)
      || (kind === 'course' && !courseModuleId(key))) return null;
  const v = parseSyncValue(kind as SyncKind, value);
  if (v === undefined) return null;
  return { kind: kind as SyncKind, key, value: v, updatedAt };
}

/** A record from this device's storage: it keeps what is still to be sent with it. */
function parseStoredRecord(r: unknown): SyncRecord | null {
  const ok = parseSyncRecord(r);
  if (ok?.kind !== 'listening') return ok;
  const { reachedAt, beganWithoutSavedPlace, follows, notShownHere, stoodAt } = r as SyncRecord;
  if (intMin0(reachedAt)) ok.reachedAt = reachedAt;
  if (beganWithoutSavedPlace === true) ok.beganWithoutSavedPlace = true;
  if (intMin0(follows)) ok.follows = follows;
  if (notShownHere === true) ok.notShownHere = true;
  const stood = parseSyncValue('listening', stoodAt);
  if (stood) ok.stoodAt = stood;
  return ok;
}

/** Last write wins; on a tie the incoming record wins only if it is the server's (it already applied the same rule). */
export const newer = (incoming: SyncRecord, current: SyncRecord | undefined) => !current || incoming.updatedAt > current.updatedAt;

const completed = (record?: SyncRecord) =>
  record?.kind === 'course' && (record.value as CourseModuleActivity | null)?.completed === true;

/** Module completion is durable while the most recent unfinished visit sets the resume target. */
function keepCompletion(winner: SyncRecord, other?: SyncRecord): SyncRecord {
  return winner.kind === 'course' && !completed(winner) && completed(other)
    ? { ...winner, value: { completed: true } } : winner;
}

const isGuestCourseRecord = (record: SyncRecord) => record.kind === 'course'
  || (record.kind === 'reading' && record.key.startsWith('lesson:') && courseModuleId(record.key.slice(7)));

/** Is place `a` further on in the text or recording than `b`? */
function furtherOn(a: SyncRecord, b: SyncRecord): boolean {
  if (!a.value || !b.value || a.kind !== b.kind) return false;
  const at = (r: SyncRecord): [number, number] => {
    if (r.kind === 'listening') { const v = r.value as ListeningPosition; return [v.trackIndex, v.positionSeconds]; }
    const v = r.value as ReadingPosition; return [v.chapterIndex, v.offsetPct];
  };
  const [x, y] = [at(a), at(b)];
  return x[0] !== y[0] ? x[0] > y[0] : x[1] > y[1];
}

/** Putting the player away saves where it stands. Within a few seconds of where it stood, that is not listening. */
const standsStill = (a: ListeningPosition, b: ListeningPosition) => a.trackIndex === b.trackIndex && Math.abs(a.positionSeconds - b.positionSeconds) <= 5;

const isPlace = (r: SyncRecord) => r.kind === 'reading' || r.kind === 'listening';

function parseRecords(stored: unknown): Record<string, SyncRecord> {
  const records: Record<string, SyncRecord> = {};
  for (const r of Object.values(stored ?? {})) { const ok = parseStoredRecord(r); if (ok) records[recordId(ok.kind, ok.key)] = ok; }
  return records;
}

/** What this device holds for one key: the account's record, or a newer place read here signed out. */
function held(snap: Snapshot, beside: Beside | undefined, id: string): SyncRecord | undefined {
  const own = snap.records[id], guest = beside?.guest[id];
  return guest && newer(guest, own) ? guest : own;
}

function parseWaiting(stored: unknown): Record<string, Waiting> {
  const waiting: Record<string, Waiting> = {};
  for (const w of Object.values(stored ?? {}) as Waiting[]) { const ok = parseStoredRecord(w); if (ok && intMin0(w.known)) waiting[recordId(ok.kind, ok.key)] = { ...ok, known: w.known }; }
  return waiting;
}

export class ProgressSync {
  private readonly kv: SyncKeyValue;
  private readonly transport: ProgressSyncTransport;
  private readonly localOwner?: string;
  private readonly earlier?: ProgressSyncOptions['earlier'];
  private readonly now: () => number;
  private readonly loadTimeoutMs: number;
  private readonly pushDelayMs: number;
  private readonly onError?: (error: unknown) => void;
  private readonly awaitAccount: boolean;
  private answered = false;
  /** Books and recordings opened before the account's first answer: when the place this device knew then was written. */
  private opened = new Map<string, number>();
  /** Books and recordings whose saved place was asked for here, or that were saved here since the answer. */
  private met = new Set<string>();
  /** Account places that came after their book or recording was opened, and have not been shown. */
  private unseen = new Set<string>();
  /** The times of the waiting places this instance wrote: another tab may have sent one of them. */
  private wrote = new Set<string>();
  /** Without `awaitAccount`: recordings whose saved place was shown here, or whose start was chosen: they count from there, back or on. */
  private shown = new Set<string>();
  /** Recordings whose chapter was just picked: the next save counts wherever it is. */
  private chosen = new Set<string>();
  /** The listening places last sent: an answer can be lost, and the account's place is this device's own then. */
  private sentPlaces = new Map<string, string>();
  private cache = new Map<string, Snapshot>();
  private besides = new Map<string, Beside>();
  private chain: Promise<unknown> = Promise.resolve();
  private running: Promise<SyncResult> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(changed: SyncRecord[]) => void>();

  constructor(o: ProgressSyncOptions) {
    this.kv = o.kv; this.transport = o.transport; this.now = o.now ?? Date.now;
    this.localOwner = o.localOwner; this.earlier = o.earlier; this.awaitAccount = !!o.awaitAccount;
    this.loadTimeoutMs = o.loadTimeoutMs ?? 2500; this.pushDelayMs = o.pushDelayMs ?? 1500; this.onError = o.onError;
  }

  private owner(): string { return this.localOwner ?? this.transport.account() ?? DEVICE; }

  /** One read-modify-write at a time, so a sync and a write never lose each other's records. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async snapshot(owner: string): Promise<Snapshot> {
    const hit = this.cache.get(owner);
    if (hit) return hit;
    let snap: Snapshot = { records: {}, dirty: [], cursor: null };
    try {
      const raw = await this.kv.get(storageKey(owner));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Snapshot>;
        const records = parseRecords(parsed.records);
        snap = { records, dirty: (parsed.dirty ?? []).filter((id) => typeof id === 'string' && id in records), cursor: typeof parsed.cursor === 'string' ? parsed.cursor : null };
      }
    } catch { /* unreadable storage starts empty: the server copy refills it */ }
    const loaded = this.cache.get(owner);
    if (loaded) return loaded;
    this.cache.set(owner, snap);
    return snap;
  }

  private async stored(owner: string, name: keyof Beside): Promise<unknown> {
    try { return JSON.parse(await this.kv.get(`${storageKey(owner)}:${name}`) ?? '{}'); } catch { return {}; }
  }

  private async beside(owner: string): Promise<Beside> {
    const hit = this.besides.get(owner);
    if (hit) return hit;
    const read = {
      waiting: this.awaitAccount ? parseWaiting(await this.stored(owner, 'waiting')) : {},
      guest: parseRecords(await this.stored(owner, 'guest')), earlier: parseRecords(await this.stored(owner, 'earlier')),
    };
    const loaded = this.besides.get(owner);
    if (loaded) return loaded;
    this.besides.set(owner, read);
    return read;
  }

  /** Changes one kind of kept place on top of what any tab has stored by now. */
  private async keep<N extends keyof Beside>(owner: string, name: N, change: (now: Beside[N]) => Beside[N]): Promise<void> {
    const raw = await this.stored(owner, name);
    const now = (name === 'waiting' ? parseWaiting(raw) : parseRecords(raw)) as Beside[N];
    const next = change(now);
    if (Object.keys(now).length || Object.keys(next).length) await this.kv.set(`${storageKey(owner)}:${name}`, JSON.stringify(next));
    this.besides.set(owner, { ...await this.beside(owner), [name]: next });
  }

  private async persist(owner: string, snap: Snapshot): Promise<void> {
    await this.kv.set(storageKey(owner), JSON.stringify(snap));
    this.cache.set(owner, snap);
  }

  /** Subscribe to server changes and local course activity. Returns the unsubscribe. */
  subscribe(listener: (changed: SyncRecord[]) => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }

  private notify(changed: SyncRecord[]) {
    if (changed.length) for (const listener of this.listeners) { try { listener(changed); } catch { /* listener error */ } }
  }

  async get<K extends SyncKind>(kind: K, key: string): Promise<SyncRecord<K> | null> {
    const owner = this.owner();
    const [snap, beside] = [await this.snapshot(owner), await this.beside(owner)];
    const id = recordId(kind, key);
    return ((beside.waiting[id] ?? held(snap, beside, id)) as unknown as SyncRecord<K> | undefined) ?? null;
  }

  async list<K extends SyncKind>(kind: K): Promise<SyncRecord<K>[]> {
    const owner = this.owner();
    const [snap, beside] = [await this.snapshot(owner), await this.beside(owner)];
    const guests = Object.fromEntries(Object.keys(beside.guest).map((id) => [id, held(snap, beside, id)!]));
    return Object.values({ ...snap.records, ...guests, ...beside.waiting }).filter((r): r is SyncRecord<K> => r.kind === kind);
  }

  /** A place further on than the present one that a newer place replaced at sign-in (kept on this device), or null. */
  async earlierPlace<K extends 'reading' | 'listening'>(kind: K, key: string): Promise<SyncRecord<K> | null> {
    const kept = (await this.beside(this.owner())).earlier[recordId(kind, key)] as SyncRecord<K> | undefined;
    const present = await this.get(kind, key);
    return kept && (!present || furtherOn(kept, present)) ? kept : null;
  }

  /** Writes on the device now (updatedAt strictly after the record it replaces) and schedules a push. */
  async set<K extends SyncKind>(kind: K, key: string, value: SyncValues[K] | null): Promise<SyncRecord<K>> {
    if (!isSyncKey(key) || (kind === 'course' && !courseModuleId(key))) throw new Error(`Invalid sync key: ${String(key)}`);
    const v = parseSyncValue(kind, value);
    if (v === undefined) throw new Error(`Invalid ${kind} value for ${key}`);
    const owner = this.owner();
    const rec = await this.serial(async () => {
      const snap = await this.snapshot(owner);
      const id = recordId(kind, key);
      const beside = await this.beside(owner);
      const prev = held(snap, beside, id);
      // Saving the place it already has (a reader re-reporting the page it just restored) changes nothing: re-stamping
      // it would make a stale place opened offline look newer than a later place from another device.
      if (completed(prev) || (prev && JSON.stringify(prev.value) === JSON.stringify(v))) return prev as SyncRecord<K>;
      const now = Math.floor(this.now());
      const r: SyncRecord<K> = { kind, key, value: v, updatedAt: Math.max(now, prev ? prev.updatedAt + 1 : 0) };
      if (kind === 'listening') {
        const chosen = this.chosen.delete(`${owner}|${id}`);
        if (!chosen && prev?.stoodAt && v && standsStill(prev.stoodAt, v as ListeningPosition)) return prev as SyncRecord<K>;
      }
      if (kind === 'listening' && !this.awaitAccount) {
        r.reachedAt = now;
        if (owner !== DEVICE) {
          const shown = this.shown.has(`${owner}|${id}`);
          if (!shown && prev?.notShownHere && !furtherOn(r, prev)) return prev as SyncRecord<K>;
          const follows = snap.dirty.includes(id) ? prev?.follows : prev?.updatedAt;
          if (!shown && (!prev?.value || prev.beganWithoutSavedPlace)) r.beganWithoutSavedPlace = true;
          else if (follows !== undefined) r.follows = follows;
        }
      }
      await this.persist(owner, { ...snap, records: { ...snap.records, [id]: r }, dirty: snap.dirty.includes(id) ? snap.dirty : [...snap.dirty, id] });
      await this.passed(owner, r);
      return r;
    });
    if (kind === 'course') this.notify([rec]);
    this.schedule();
    return rec;
  }

  /** A kept place that the reader has passed is not kept any longer. */
  private async passed(owner: string, now: SyncRecord): Promise<void> {
    const id = recordId(now.kind, now.key);
    const kept = (await this.beside(owner)).earlier[id];
    if (kept && !furtherOn(kept, now)) await this.keep(owner, 'earlier', ({ [id]: _, ...rest }) => rest);
  }

  private schedule(): void {
    if (this.pushDelayMs <= 0 || this.transport.account() === null) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, this.pushDelayMs);
  }

  /** Sends now whatever a debounce is holding (call on app background / page hide). */
  flush(): Promise<SyncResult> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    // The current exchange may have taken its snapshot before the latest save.
    return this.running ? this.running.then(() => this.sync()) : this.sync();
  }

  /** Push the unsent records, then pull what changed elsewhere. Safe to call any time; concurrent calls share one run. */
  sync(): Promise<SyncResult> {
    if (this.running) return this.running;
    this.running = this.syncOnce().finally(() => { this.running = null; });
    return this.running;
  }

  /**
   * Storage steps run in the serial chain; the network calls run outside it, so a write on the device never waits for
   * the server. A record rewritten while its older copy was in flight stays unsent and goes next time.
   */
  private async syncOnce(): Promise<SyncResult> {
    const account = this.transport.account();
    if (account === null) return { ok: true, pushed: 0, pulled: 0 };
    const changed: SyncRecord[] = [];
    try {
      const guests = await this.serial(async () => {
        let snap = await this.snapshot(account);
        // Records written while signed out move into the account (last write wins against what it already has). Places wait
        // beside them until the account's own have been read.
        const device = await this.snapshot(DEVICE);
        if (device.dirty.length) {
          const records = { ...snap.records }; const dirty = new Set(snap.dirty);
          const guestRecords = { ...device.records }; const guest: Beside['guest'] = {};
          for (const id of device.dirty) {
            const r = device.records[id];
            if (!r) continue;
            const current = records[id];
            if (isPlace(r)) guest[id] = r; else {
              const winner = !current || newer(r, current) ? keepCompletion(r, current) : keepCompletion(current, r);
              if (winner !== current) { records[id] = winner; dirty.add(id); changed.push(winner); }
            }
            if (isGuestCourseRecord(r)) delete guestRecords[id];
          }
          snap = { ...snap, records, dirty: [...dirty] };
          if (Object.keys(guest).length) await this.keep(account, 'guest', (now) => {
            const next = { ...now };
            for (const [id, r] of Object.entries(guest)) if (newer(r, next[id])) next[id] = r;
            return next;
          });
          await this.persist(account, snap);
          await this.persist(DEVICE, { ...device, records: guestRecords, dirty: [] });
        }
        return Object.keys((await this.beside(account)).guest).length > 0
          || snap.dirty.some((id) => snap.records[id]?.beganWithoutSavedPlace);
      });
      // Places read signed out, and recordings begun without the account's place, meet the account's own before anything is sent.
      const met = guests ? await this.receive(account, changed) : null;
      const sending = await this.serial(async () => {
        const snap = await this.snapshot(account);
        return snap.dirty.map((id) => snap.records[id]).filter(Boolean);
      });

      let pushed = 0;
      for (let i = 0; i < sending.length; i += 200) {
        const batch = sending.slice(i, i + 200);
        if (this.transport.account() !== account) throw new Error('The progress account changed.');
        for (const r of batch) if (r.kind === 'listening') this.sentPlaces.set(`${account}|${recordId(r.kind, r.key)}`, JSON.stringify(r.value));
        const answer = await this.transport.push(batch);
        pushed += answer.records.length;
        await this.serial(async () => {
          const snap = await this.snapshot(account);
          const records = { ...snap.records };
          const sent = new Map(batch.map((r) => [recordId(r.kind, r.key), r.updatedAt]));
          const values = new Map(batch.map((r) => [recordId(r.kind, r.key), JSON.stringify(r.value)]));
          for (const raw of answer.records) {
            const w = parseSyncRecord(raw); if (!w) continue;
            const id = recordId(w.kind, w.key); const cur = records[id];
            if (w.kind === 'listening' && cur && cur.updatedAt > (sent.get(id) ?? Infinity)) {
              // Saved again since it was sent. Ours was taken: what follows is newer, whatever time the server gave it.
              if (JSON.stringify(w.value) === values.get(id)) { records[id] = this.after(account, cur, w); continue; }
              if (cur.beganWithoutSavedPlace && !furtherOn(cur, w)) { records[id] = this.arrived(account, w, cur); changed.push(w); continue; }
            }
            // The server already applied last-write-wins: its answer replaces what we sent, unless we wrote again since.
            if (!cur || cur.updatedAt <= (sent.get(id) ?? -1) || w.updatedAt > cur.updatedAt) {
              const winner = keepCompletion(w, cur);
              if (!cur || cur.updatedAt !== winner.updatedAt || JSON.stringify(cur.value) !== JSON.stringify(winner.value)) changed.push(winner);
              const ours = JSON.stringify(w.value) === values.get(id);
              records[id] = ours ? winner : this.arrived(account, winner, cur);
              if (ours && w.kind === 'listening') this.shown.add(`${account}|${id}`);
            } else {
              const winner = keepCompletion(cur, w);
              if (winner !== cur) { records[id] = winner; changed.push(winner); }
            }
          }
          // A server can gain course sync support or restore an entitlement after the write.
          const refused = new Set(answer.rejected.filter((r) => r.kind !== 'course'
            || !['unknown kind', 'This module is unavailable to this account.'].includes(r.reason)).map((r) => recordId(r.kind, r.key)));
          // Settled: answered (accepted or refused, a refused one will never pass) and not rewritten since it was sent.
          const dirty = snap.dirty.filter((id) => {
            const answered = refused.has(id) || answer.records.some((r) => recordId(r.kind, r.key) === id);
            const rewritten = (snap.records[id]?.updatedAt ?? 0) > (sent.get(id) ?? Infinity);
            return !answered || rewritten;
          });
          // A book the server refused is not on the shelf: do not go on showing it there.
          for (const id of refused) {
            const r = records[id];
            if (r?.kind === 'library' && !dirty.includes(id)) { delete records[id]; changed.push({ ...r, value: null }); }
          }
          await this.persist(account, { ...snap, records, dirty });
        });
        if (answer.rejected.length) this.onError?.(new Error(`Server refused ${answer.rejected.map((r) => `${r.kind} ${r.key}: ${r.reason}`).join('; ')}`));
      }

      const n = met ?? await this.receive(account, changed);
      return { ok: true, pushed, pulled: n };
    } catch (error) {
      this.onError?.(error);
      return { ok: false, error };
    } finally {
      this.notify(changed);
    }
  }

  /**
   * A listening place from the account in the place of `was`, while a player may still stand there. One that began for want
   * of the account's place may not move it back; any other counts as soon as it has gone on playing.
   */
  private arrived(account: string, r: SyncRecord, was: SyncRecord | undefined): SyncRecord {
    if (r.kind !== 'listening' || !r.value) return r;
    const hidden = !this.awaitAccount && !this.shown.has(`${account}|${recordId(r.kind, r.key)}`) && (!was?.value || was.beganWithoutSavedPlace || was.notShownHere);
    const stood = was?.stoodAt ?? was?.value;
    return { ...r, ...(hidden ? { notShownHere: true as const } : {}), ...(stood ? { stoodAt: stood as ListeningPosition } : {}) };
  }

  /** What was saved here after `taken`, this device's own place that the account now holds under a time of its own. */
  private after(account: string, r: SyncRecord, taken: SyncRecord): SyncRecord {
    this.shown.add(`${account}|${recordId(r.kind, r.key)}`);
    const { beganWithoutSavedPlace: _, ...next } = r;
    return { ...next, updatedAt: Math.max(r.updatedAt, taken.updatedAt + 1), follows: taken.updatedAt };
  }

  /** Pulls what changed elsewhere and joins it with what this device holds. Returns how many records it changed. */
  private async receive(account: string, changed: SyncRecord[]): Promise<number> {
    const { cursor } = await this.snapshot(account);
    if (this.transport.account() !== account) throw new Error('The progress account changed.');
    const pulled = await this.transport.pull(cursor);
    return this.serial(async () => {
      const snap = await this.snapshot(account);
      const records = { ...snap.records };
      let count = 0;
      const again = new Set<string>(); // ours, and still to be sent
      for (const raw of pulled.records) {
        const r = parseSyncRecord(raw); if (!r) continue;
        const id = recordId(r.kind, r.key);
        const current = records[id];
        if (r.kind === 'listening' && !this.awaitAccount && current && snap.dirty.includes(id)) {
          // Still to be sent: the server decides, with what is sent along. This device's clock may be wrong.
          if (JSON.stringify(r.value) === this.sentPlaces.get(`${account}|${id}`)) { records[id] = this.after(account, current, r); again.add(id); continue; }
          if (!current.beganWithoutSavedPlace || furtherOn(current, r)) continue;
          records[id] = this.arrived(account, r, current); changed.push(r); count += 1;
          continue;
        }
        const winner = !current || newer(r, current) ? keepCompletion(r, current) : keepCompletion(current, r);
        if (winner !== current) {
          // The same place under a new time: this device stands there, or where it stood before.
          records[id] = current && !current.stoodAt && !current.notShownHere && JSON.stringify(current.value) === JSON.stringify(winner.value) ? winner : this.arrived(account, winner, current);
          changed.push(winner); count += 1;
        }
      }
      // A pulled record that beat a local unsent one replaces it; the local one is no longer sent.
      const dirty = snap.dirty.filter((id) => records[id] === snap.records[id] || again.has(id)
        || (completed(snap.records[id]) && completed(records[id])));
      const guests = parseRecords(await this.stored(account, 'guest'));
      const waiting = this.awaitAccount ? parseWaiting(await this.stored(account, 'waiting')) : {};
      const lost: SyncRecord[] = [];
      const take = (id: string, r: SyncRecord) => { records[id] = r; if (!dirty.includes(id)) dirty.push(id); };
      for (const id of new Set([...Object.keys(guests), ...Object.keys(waiting)])) {
        const guest = guests[id], own = records[id];
        if (guest) {
          lost.push(guest, ...[snap.records[id], own].filter((r) => !!r),
            ...pulled.records.map(parseSyncRecord).filter((r): r is SyncRecord => !!r && recordId(r.kind, r.key) === id));
          if (newer(guest, own)) { take(id, guest); changed.push(guest); }
        }
        if (!waiting[id]) continue;
        const { known, ...place } = waiting[id];
        // The account's own place decides. One this instance wrote and another tab sent is not somebody else's.
        if (known === CHOSEN) {
          // A chosen start counts by its time alone; a recording still playing here goes on counting.
          if (own && own.updatedAt > place.updatedAt) { lost.push(place); continue; }
          if (own) lost.push(own);
        } else if (own && own.updatedAt > known && !this.wrote.has(`${id}|${own.updatedAt}`)) { this.unseen.add(id); lost.push(place); continue; }
        const mine = { ...place, updatedAt: Math.max(place.updatedAt, (own?.updatedAt ?? 0) + 1, known === CHOSEN ? 0 : known + 1) };
        if (known !== CHOSEN && guest && newer(guest, mine)) { this.unseen.add(id); lost.push(place); continue; }
        take(id, { ...mine, updatedAt: Math.max(mine.updatedAt, (records[id]?.updatedAt ?? 0) + 1) });
        this.opened.delete(id);
        this.schedule();
      }
      if (this.awaitAccount) {
        this.answered = true;
        for (const [id, known] of this.opened) if ((records[id]?.updatedAt ?? 0) > known) this.unseen.add(id);
        this.opened.clear();
      }
      await this.persist(account, { records, dirty, cursor: pulled.cursor ?? snap.cursor });
      const kept = lost.filter((r) => furtherOn(r, records[recordId(r.kind, r.key)]));
      if (kept.length) await this.keep(account, 'earlier', (now) => {
        const next = { ...now };
        for (const r of kept) { const id = recordId(r.kind, r.key); if (!next[id] || furtherOn(r, next[id])) next[id] = r; }
        return next;
      });
      const { earlier } = await this.beside(account);
      for (const id of Object.keys(earlier)) if (records[id]) await this.passed(account, records[id]);
      // Settled, here or by another tab: this tab's copies go too.
      if (Object.keys(guests).length) await this.keep(account, 'guest', () => ({}));
      if (Object.keys(waiting).length) await this.keep(account, 'waiting', () => ({}));
      this.besides.set(account, { ...await this.beside(account), guest: {}, waiting: {} });
      return count;
    });
  }

  /** Sync, but answer from the device if the server is slow or unreachable. True when the account answered. */
  private async freshen(): Promise<boolean> {
    if (this.transport.account() === null) return false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const answered = await Promise.race([this.sync().then((r) => r.ok), new Promise<false>((resolve) => { t = setTimeout(() => resolve(false), this.loadTimeoutMs); })]);
    if (t) clearTimeout(t);
    return answered;
  }

  /** The account's place for this book came after the reader had read on elsewhere: it stays until it is shown. */
  keepUnseenPlace(bookId: string): void { if (this.awaitAccount) this.unseen.add(recordId('reading', bookId)); }
  /** The reader now shows the account's place for this book: what is read from here counts. */
  placeSeen(bookId: string): void {
    const id = recordId('reading', bookId);
    this.unseen.delete(id);
    const owner = this.owner(); const snap = this.cache.get(owner);
    if (this.awaitAccount && !this.answered) this.opened.set(id, (snap && held(snap, this.besides.get(owner), id)?.updatedAt) ?? 0);
  }

  private async loadPlace<K extends 'reading' | 'listening'>(kind: K, key: string): Promise<SyncValues[K] | null> {
    const answered = await this.freshen();
    if (kind === 'listening' && this.owner() !== DEVICE) await this.serial(async () => {
      const owner = this.owner(); const id = recordId(kind, key);
      const snap = await this.snapshot(owner); const here = snap.records[id];
      if (!this.awaitAccount && !answered && (!here?.value || here.beganWithoutSavedPlace)) { this.shown.delete(`${owner}|${id}`); return; }
      this.shown.add(`${owner}|${id}`);
      if (!here?.notShownHere && !here?.stoodAt) return;
      const { notShownHere: _, stoodAt: __, ...seen } = here;
      await this.persist(owner, { ...snap, records: { ...snap.records, [id]: seen } });
    });
    if (this.awaitAccount) await this.serial(async () => {
      const id = recordId(kind, key);
      this.unseen.delete(id);
      this.met.add(id);
      const owner = this.owner(); const [snap, beside] = [await this.snapshot(owner), await this.beside(owner)];
      if (!this.answered) this.opened.set(id, beside.waiting[id]?.known ?? held(snap, beside, id)?.updatedAt ?? 0);
    });
    // Signed out on a phone: a place the host kept before this store did is shown, never kept as a record.
    const own = await this.get(kind, key);
    if (own || !this.earlier || this.owner() !== DEVICE || !isSyncKey(key)) return own?.value ?? null;
    return parseSyncValue(kind, await this.earlier(kind, key).catch(() => null)) ?? null;
  }

  private async savePlace<K extends 'reading' | 'listening'>(kind: K, key: string, place: SyncValues[K]): Promise<void> {
    const id = recordId(kind, key);
    const value = parseSyncValue(kind, place);
    const waits = this.awaitAccount && !!value && isSyncKey(key) && await this.serial(async () => {
      if (this.unseen.has(id)) return true;
      const owner = this.owner();
      const snap = await this.snapshot(owner);
      if (this.answered) {
        // Playing or open since before this account's records were here, and nobody has seen what it holds.
        if (!this.met.has(id) && snap.records[id]) { this.unseen.add(id); return true; }
        this.met.add(id);
        return false;
      }
      const known = Math.max((await this.beside(owner)).waiting[id]?.known ?? 0, this.opened.get(id) ?? 0);
      const w: Waiting = { kind, key, value, updatedAt: Math.floor(this.now()), known };
      this.wrote.add(`${id}|${w.updatedAt}`);
      await this.keep(owner, 'waiting', (now) => ({ ...now, [id]: w }));
      return true;
    });
    if (!waits) await this.set(kind, key, place);
  }

  /** The reader's PositionStore over this sync: places keyed by the reader's bookId. */
  positionStore(): PositionStore {
    return { load: (bookId) => this.loadPlace('reading', bookId), save: (bookId, position) => this.savePlace('reading', bookId, position) };
  }

  /** The player's ProgressStore over this sync: places keyed by playlist id. */
  listeningStore(): ProgressStore {
    return { load: (playlistId) => this.loadPlace('listening', playlistId), save: (playlistId, position) => this.savePlace('listening', playlistId, position),
      begun: (playlistId) => {
        const id = recordId('listening', playlistId);
        this.unseen.delete(id); this.met.add(id); this.shown.add(`${this.owner()}|${id}`); this.chosen.add(`${this.owner()}|${id}`);
        if (this.awaitAccount && !this.answered) this.opened.set(id, CHOSEN);
      } };
  }

  /** Library membership: the works on the shelf, newest first. */
  async library(): Promise<string[]> {
    return (await this.list('library')).filter((r) => r.value !== null).sort((a, b) => (b.value!.addedAt - a.value!.addedAt)).map((r) => r.key);
  }
  async addToLibrary(workId: string): Promise<void> { await this.set('library', workId, { addedAt: Math.floor(this.now()) }); }
  async removeFromLibrary(workId: string): Promise<void> { await this.set('library', workId, null); }
}

/** The account server's wire shape: snake_case envelope, the kit's own value shapes. */
interface WireRecord { kind: string; key: string; value: unknown; updated_at: number; reached_seconds_ago?: number; began_without_saved_place?: true; follows_updated_at?: number }
/** The added fields are for listening places only; a server that does not know them ignores them. */
const toWire = (r: SyncRecord, now: number): WireRecord => ({ kind: r.kind, key: r.key, value: r.value, updated_at: r.updatedAt,
  ...(r.reachedAt === undefined ? {} : { reached_seconds_ago: Math.max(0, Math.floor((now - r.reachedAt) / 1000)) }),
  ...(r.beganWithoutSavedPlace ? { began_without_saved_place: true as const } : {}),
  ...(r.follows === undefined ? {} : { follows_updated_at: r.follows }) });
const fromWire = (w: unknown): SyncRecord | null => {
  if (!w || typeof w !== 'object') return null;
  const o = w as Record<string, unknown>;
  return parseSyncRecord({ kind: o.kind, key: o.key, value: o.value, updatedAt: o.updated_at });
};

export interface HttpProgressTransportOptions {
  /** e.g. https://my.example.com (no trailing slash). */
  baseUrl: string;
  /** The vertical key sent as X-App: the server keeps each app's records apart. */
  appKey: string;
  /** The signed-in account's id and bearer token, or null when signed out. */
  session: () => { accountId: string; token: string } | null;
  fetch?: typeof fetch;
  /** The clock `reachedAt` was read from. Defaults to Date.now. */
  now?: () => number;
}

/** A transport for the account server's `GET|PUT /api/sync/progress` (openshelf `SyncProgressController`). */
export function httpProgressTransport(o: HttpProgressTransportOptions): ProgressSyncTransport {
  const f = o.fetch ?? fetch;
  const call = async (method: 'GET' | 'PUT', query: string, body?: unknown) => {
    const s = o.session();
    if (!s) throw new Error('Signed out');
    const res = await f(`${o.baseUrl}/api/sync/progress${query}`, {
      method,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-App': o.appKey, Authorization: `Bearer ${s.token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null) as { data?: Record<string, unknown>; message?: string } | null;
    if (!res.ok) throw new Error(json?.message ? `${json.message} (HTTP ${res.status})` : `HTTP ${res.status}`);
    return json?.data ?? {};
  };
  return {
    account: () => o.session()?.accountId ?? null,
    pull: async (cursor) => {
      const d = await call('GET', cursor ? `?since=${encodeURIComponent(cursor)}` : '');
      return { records: ((d.records as unknown[]) ?? []).map(fromWire).filter((r): r is SyncRecord => r !== null), cursor: typeof d.cursor === 'string' ? d.cursor : null };
    },
    push: async (records) => {
      const d = await call('PUT', '', { records: records.map((r) => toWire(r, (o.now ?? Date.now)())) });
      return {
        records: ((d.records as unknown[]) ?? []).map(fromWire).filter((r): r is SyncRecord => r !== null),
        rejected: ((d.rejected as SyncRejection[]) ?? []).filter((r) => r && typeof r.key === 'string'),
      };
    },
  };
}

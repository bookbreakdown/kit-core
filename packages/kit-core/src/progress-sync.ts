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

/** A place saved before the account's first answer, and when the place this device knew then was written. */
type Waiting = SyncRecord & { known: number };
interface Snapshot { records: Record<string, SyncRecord>; dirty: string[]; cursor: string | null; waiting?: Record<string, Waiting>;
  /** Places read signed out, until the account's own are here. */
  guest?: Record<string, SyncRecord>;
  /** Places further on that a newer one replaced at sign-in. */
  earlier?: Record<string, SyncRecord> }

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

const isPlace = (r: SyncRecord) => r.kind === 'reading' || r.kind === 'listening';

function parseRecords(stored: unknown): Record<string, SyncRecord> {
  const records: Record<string, SyncRecord> = {};
  for (const r of Object.values(stored ?? {})) { const ok = parseSyncRecord(r); if (ok) records[recordId(ok.kind, ok.key)] = ok; }
  return records;
}

/** What this device holds for one key: the account's record, or a newer place read here signed out. */
function held(snap: Snapshot, id: string): SyncRecord | undefined {
  const own = snap.records[id], guest = snap.guest?.[id];
  return guest && newer(guest, own) ? guest : own;
}

function parseWaiting(stored: unknown): Record<string, Waiting> {
  const waiting: Record<string, Waiting> = {};
  for (const w of Object.values(stored ?? {}) as Waiting[]) { const ok = parseSyncRecord(w); if (ok && intMin0(w.known)) waiting[recordId(ok.kind, ok.key)] = { ...ok, known: w.known }; }
  return waiting;
}

export class ProgressSync {
  private readonly kv: SyncKeyValue;
  private readonly transport: ProgressSyncTransport;
  private readonly localOwner?: string;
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
  private cache = new Map<string, Snapshot>();
  private chain: Promise<unknown> = Promise.resolve();
  private running: Promise<SyncResult> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(changed: SyncRecord[]) => void>();

  constructor(o: ProgressSyncOptions) {
    this.kv = o.kv; this.transport = o.transport; this.now = o.now ?? Date.now;
    this.localOwner = o.localOwner; this.awaitAccount = !!o.awaitAccount;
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
        if (parsed.guest) snap.guest = parseRecords(parsed.guest);
        if (parsed.earlier) snap.earlier = parseRecords(parsed.earlier);
        if (this.awaitAccount && parsed.waiting) snap.waiting = parseWaiting(parsed.waiting);
      }
    } catch { /* unreadable storage starts empty: the server copy refills it */ }
    const loaded = this.cache.get(owner);
    if (loaded) return loaded;
    this.cache.set(owner, snap);
    return snap;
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
    const snap = await this.snapshot(this.owner());
    const id = recordId(kind, key);
    return ((snap.waiting?.[id] ?? held(snap, id)) as SyncRecord<K> | undefined) ?? null;
  }

  async list<K extends SyncKind>(kind: K): Promise<SyncRecord<K>[]> {
    const snap = await this.snapshot(this.owner());
    const guests = Object.fromEntries(Object.keys(snap.guest ?? {}).map((id) => [id, held(snap, id)!]));
    return Object.values({ ...snap.records, ...guests, ...snap.waiting }).filter((r): r is SyncRecord<K> => r.kind === kind);
  }

  /** A place further on than the present one that a newer place replaced at sign-in (kept on this device), or null. */
  async earlierPlace<K extends 'reading' | 'listening'>(kind: K, key: string): Promise<SyncRecord<K> | null> {
    const kept = (await this.snapshot(this.owner())).earlier?.[recordId(kind, key)] as SyncRecord<K> | undefined;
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
      const prev = held(snap, id);
      // Saving the place it already has (a reader re-reporting the page it just restored) changes nothing: re-stamping
      // it would make a stale place opened offline look newer than a later place from another device.
      if (completed(prev) || (prev && JSON.stringify(prev.value) === JSON.stringify(v))) return prev as SyncRecord<K>;
      const r: SyncRecord<K> = { kind, key, value: v, updatedAt: Math.max(Math.floor(this.now()), prev ? prev.updatedAt + 1 : 0) };
      await this.persist(owner, { ...snap, records: { ...snap.records, [id]: r }, dirty: snap.dirty.includes(id) ? snap.dirty : [...snap.dirty, id] });
      return r;
    });
    if (kind === 'course') this.notify([rec]);
    this.schedule();
    return rec;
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
          const guestRecords = { ...device.records }; const guest = { ...snap.guest };
          for (const id of device.dirty) {
            const r = device.records[id];
            if (!r) continue;
            const current = records[id];
            if (isPlace(r)) { if (newer(r, guest[id])) guest[id] = r; } else {
              const winner = !current || newer(r, current) ? keepCompletion(r, current) : keepCompletion(current, r);
              if (winner !== current) { records[id] = winner; dirty.add(id); changed.push(winner); }
            }
            if (isGuestCourseRecord(r)) delete guestRecords[id];
          }
          snap = { ...snap, records, dirty: [...dirty], guest };
          await this.persist(account, snap);
          await this.persist(DEVICE, { ...device, records: guestRecords, dirty: [] });
        }
        return Object.keys(snap.guest ?? {}).length > 0;
      });
      // Places read signed out meet the account's own before anything is sent.
      const met = guests ? await this.receive(account, changed) : null;
      const sending = await this.serial(async () => {
        const snap = await this.snapshot(account);
        return snap.dirty.map((id) => snap.records[id]).filter(Boolean);
      });

      let pushed = 0;
      for (let i = 0; i < sending.length; i += 200) {
        const batch = sending.slice(i, i + 200);
        if (this.transport.account() !== account) throw new Error('The progress account changed.');
        const answer = await this.transport.push(batch);
        pushed += answer.records.length;
        await this.serial(async () => {
          const snap = await this.snapshot(account);
          const records = { ...snap.records };
          const sent = new Map(batch.map((r) => [recordId(r.kind, r.key), r.updatedAt]));
          for (const raw of answer.records) {
            const w = parseSyncRecord(raw); if (!w) continue;
            const id = recordId(w.kind, w.key); const cur = records[id];
            // The server already applied last-write-wins: its answer replaces what we sent, unless we wrote again since.
            if (!cur || cur.updatedAt <= (sent.get(id) ?? -1) || w.updatedAt > cur.updatedAt) {
              const winner = keepCompletion(w, cur);
              if (!cur || cur.updatedAt !== winner.updatedAt || JSON.stringify(cur.value) !== JSON.stringify(winner.value)) changed.push(winner);
              records[id] = winner;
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

  /** Pulls what changed elsewhere and joins it with what this device holds. Returns how many records it changed. */
  private async receive(account: string, changed: SyncRecord[]): Promise<number> {
    if (this.transport.account() !== account) throw new Error('The progress account changed.');
    const pulled = await this.transport.pull((await this.snapshot(account)).cursor);
    return this.serial(async () => {
      const snap = await this.snapshot(account);
      const records = { ...snap.records };
      let count = 0;
      for (const raw of pulled.records) {
        const r = parseSyncRecord(raw); if (!r) continue;
        const id = recordId(r.kind, r.key);
        const current = records[id];
        const winner = !current || newer(r, current) ? keepCompletion(r, current) : keepCompletion(current, r);
        if (winner !== current) { records[id] = winner; changed.push(winner); count += 1; }
      }
      // A pulled record that beat a local unsent one replaces it; the local one is no longer sent.
      const dirty = snap.dirty.filter((id) => records[id] === snap.records[id]
        || (completed(snap.records[id]) && completed(records[id])));
      const earlier = { ...snap.earlier };
      for (const [id, guest] of Object.entries(snap.guest ?? {})) {
        if (newer(guest, records[id])) { records[id] = guest; if (!dirty.includes(id)) dirty.push(id); changed.push(guest); }
        const lost = [snap.records[id], ...pulled.records.map(parseSyncRecord).filter((r) => r && recordId(r.kind, r.key) === id), guest];
        for (const r of lost) if (r && furtherOn(r, records[id]) && (!earlier[id] || furtherOn(r, earlier[id]))) earlier[id] = r;
      }
      if (this.awaitAccount) {
        this.answered = true;
        const overtaken = (id: string, known: number) => (records[id]?.updatedAt ?? 0) > known;
        for (const [id, known] of this.opened) if (overtaken(id, known)) this.unseen.add(id);
        this.opened.clear();
        for (const [id, { known, ...place }] of Object.entries(snap.waiting ?? {})) {
          if (overtaken(id, known)) { this.unseen.add(id); continue; }
          records[id] = { ...place, updatedAt: Math.max(place.updatedAt, known + 1) };
          if (!dirty.includes(id)) dirty.push(id);
          this.schedule();
        }
      }
      await this.persist(account, { records, dirty, cursor: pulled.cursor ?? snap.cursor, ...(Object.keys(earlier).length ? { earlier } : {}) });
      return count;
    });
  }

  /** Sync, but answer from the device if the server is slow or unreachable. */
  private async freshen(): Promise<void> {
    if (this.transport.account() === null) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.sync(), new Promise((resolve) => { t = setTimeout(resolve, this.loadTimeoutMs); })]);
    if (t) clearTimeout(t);
  }

  /** The account's place for this book came after the reader had read on elsewhere: it stays until it is shown. */
  keepUnseenPlace(bookId: string): void { if (this.awaitAccount) this.unseen.add(recordId('reading', bookId)); }
  /** The reader now shows the account's place for this book: what is read from here counts. */
  placeSeen(bookId: string): void {
    const id = recordId('reading', bookId);
    this.unseen.delete(id);
    const snap = this.cache.get(this.owner());
    if (this.awaitAccount && !this.answered) this.opened.set(id, (snap && held(snap, id)?.updatedAt) ?? 0);
  }

  private async loadPlace<K extends 'reading' | 'listening'>(kind: K, key: string): Promise<SyncValues[K] | null> {
    await this.freshen();
    if (this.awaitAccount) await this.serial(async () => {
      const id = recordId(kind, key);
      this.unseen.delete(id);
      this.met.add(id);
      const snap = await this.snapshot(this.owner());
      if (!this.answered) this.opened.set(id, snap.waiting?.[id]?.known ?? held(snap, id)?.updatedAt ?? 0);
    });
    return (await this.get(kind, key))?.value ?? null;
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
      const known = Math.max(snap.waiting?.[id]?.known ?? 0, this.opened.get(id) ?? 0);
      const w: Waiting = { kind, key, value, updatedAt: Math.floor(this.now()), known };
      // Another tab may have a book waiting too.
      let others: Record<string, Waiting> = {};
      try { others = parseWaiting(JSON.parse(await this.kv.get(storageKey(owner)) ?? '{}').waiting); } catch { /* unreadable: only ours */ }
      await this.persist(owner, { ...snap, waiting: { ...others, ...snap.waiting, [id]: w } });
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
    return { load: (playlistId) => this.loadPlace('listening', playlistId), save: (playlistId, position) => this.savePlace('listening', playlistId, position) };
  }

  /** Library membership: the works on the shelf, newest first. */
  async library(): Promise<string[]> {
    return (await this.list('library')).filter((r) => r.value !== null).sort((a, b) => (b.value!.addedAt - a.value!.addedAt)).map((r) => r.key);
  }
  async addToLibrary(workId: string): Promise<void> { await this.set('library', workId, { addedAt: Math.floor(this.now()) }); }
  async removeFromLibrary(workId: string): Promise<void> { await this.set('library', workId, null); }
}

/** The account server's wire shape: snake_case envelope, the kit's own value shapes. */
interface WireRecord { kind: string; key: string; value: unknown; updated_at: number }
const toWire = (r: SyncRecord): WireRecord => ({ kind: r.kind, key: r.key, value: r.value, updated_at: r.updatedAt });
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
      const d = await call('PUT', '', { records: records.map(toWire) });
      return {
        records: ((d.records as unknown[]) ?? []).map(fromWire).filter((r): r is SyncRecord => r !== null),
        rejected: ((d.rejected as SyncRejection[]) ?? []).filter((r) => r && typeof r.key === 'string'),
      };
    },
  };
}

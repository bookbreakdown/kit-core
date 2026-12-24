import { ProgressSync, courseActivity, courseProgress, httpProgressTransport, parseSyncRecord, type CourseModuleActivity, type ProgressSyncTransport, type SyncKeyValue, type SyncRecord } from '../index';

/** A key-value store per device (what the host's AsyncStorage / localStorage is). */
const memoryKv = (): SyncKeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); } };
};

/** The account server's rule (SyncProgressService): per account, last write wins by updated_at; ties keep the stored one. */
class FakeServer {
  rows = new Map<string, SyncRecord & { seq: number }>();
  seq = 0;
  offline = false;
  refuse = new Set<string>();
  push(records: SyncRecord[]) {
    if (this.offline) return Promise.reject(new TypeError('Network request failed'));
    const out: SyncRecord[] = []; const rejected: Array<{ kind: string; key: string; reason: string }> = [];
    for (const r of records) {
      const id = `${r.kind}|${r.key}`;
      if (this.refuse.has(r.key)) { rejected.push({ kind: r.kind, key: r.key, reason: 'invalid' }); continue; }
      const cur = this.rows.get(id);
      const winner = !cur || r.updatedAt > cur.updatedAt ? r : cur;
      const retainCompletion = r.kind === 'course' && ((cur?.value as CourseModuleActivity | undefined)?.completed
        || (r.value as CourseModuleActivity).completed);
      if (winner !== cur || (retainCompletion && !(cur?.value as CourseModuleActivity | undefined)?.completed)) {
        this.rows.set(id, { ...winner, ...(retainCompletion ? { value: { completed: true } } : {}), seq: ++this.seq });
      }
      const { seq: _s, ...w } = this.rows.get(id)!; out.push(w);
    }
    return Promise.resolve({ records: out, rejected });
  }
  pull(cursor: string | null) {
    if (this.offline) return Promise.reject(new TypeError('Network request failed'));
    const since = cursor ? Number(cursor) : 0;
    const records = [...this.rows.values()].filter((r) => r.seq > since).map(({ seq: _s, ...r }) => r);
    return Promise.resolve({ records, cursor: String(this.seq) });
  }
}

const transport = (server: FakeServer, who: { account: string | null }): ProgressSyncTransport => ({
  account: () => who.account,
  pull: (c) => server.pull(c),
  push: (r) => server.push(r),
});

const at = (start: number) => { let t = start; return { now: () => t, tick: (ms = 1000) => { t += ms; } }; };
const genesis512 = { chapterIndex: 4, offsetPct: 38, pageIndex: 3, anchor: { editionRevisionId: 'ec:v1-brenton:gen', path: '5:12' } };

describe('ProgressSync (OA-SYNC)', () => {
  describe('awaitAccount (a website): a place turned to before the account answered', () => {
    const start = { chapterIndex: 0, offsetPct: 10, pageIndex: 1 };
    const boot = (server: FakeServer, extra = {}) => new ProgressSync({ kv: memoryKv(), transport: transport(server, { account: 'a' }), localOwner: 'a', now: () => 9000, pushDelayMs: 0, loadTimeoutMs: 20, awaitAccount: true, ...extra });
    const holding = () => { const server = new FakeServer(); server.push([{ kind: 'reading', key: 'gen', value: genesis512, updatedAt: 1000 }]); return server; };
    it('never replaces the account’s place, then or later in the visit; the book opened again shows it', async () => {
      const server = holding(); server.offline = true;
      const sync = boot(server); const places = sync.positionStore();
      expect(await places.load('gen')).toBeNull();
      await places.save('gen', start);
      expect((await sync.sync()).ok).toBe(false);
      server.offline = false;
      expect((await sync.sync()).ok).toBe(true);
      await places.save('gen', { ...start, offsetPct: 20 });
      await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(genesis512);
      expect(await places.load('gen')).toEqual(genesis512);
      await places.save('gen', start);
      await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(start);
    });
    it('is saved once the account says it has no place for the book', async () => {
      const server = new FakeServer(); server.offline = true;
      const sync = boot(server);
      await sync.positionStore().save('gen', start);
      expect(server.rows.size).toBe(0);
      server.offline = false;
      await sync.sync(); await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(start);
    });
    const at40 = { ...genesis512, chapterIndex: 40 };
    const put = (server: FakeServer, value: typeof start, updatedAt: number, kind: 'reading' | 'listening' = 'reading') => server.push([{ kind, key: 'gen', value, updatedAt } as SyncRecord]);
    it('an old place on this device does not replace a newer one of the account', async () => {
      const server = new FakeServer(); const kv = memoryKv(); let t = 2000;
      put(server, start, 1000);
      const old = boot(server, { kv }); await old.sync();
      put(server, at40, 5000); server.offline = true; t = 9000;
      const sync = boot(server, { kv, now: () => t }); const places = sync.positionStore();
      expect(await places.load('gen')).toEqual(start);
      await places.save('gen', { ...start, offsetPct: 30 });
      server.offline = false;
      await sync.sync(); await places.save('gen', { ...start, offsetPct: 40 }); await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(at40);
    });
    it('without a newer one the place read on to is saved, and an answer between a turn and its save changes nothing', async () => {
      const server = holding(); const kv = memoryKv();
      await boot(server, { kv }).sync(); server.offline = true;
      const sync = boot(server, { kv }); const places = sync.positionStore();
      await places.load('gen'); server.offline = false; await sync.sync();
      await places.save('gen', at40); await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(at40);
    });
    it('a book opened again as the account answers shows its place, and reading on from there is saved', async () => {
      const server = holding(); server.offline = true;
      const sync = boot(server); const places = sync.positionStore();
      await places.load('gen'); await places.save('gen', start);
      server.offline = false;
      expect(await places.load('gen')).toEqual(genesis512);
      await places.save('gen', at40); await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(at40);
    });
    it('shown while the book is open, the account’s place can be read on from', async () => {
      const server = holding(); server.offline = true;
      const sync = boot(server); const places = sync.positionStore();
      await places.load('gen'); server.offline = false; await sync.sync();
      sync.placeSeen('gen');
      await places.save('gen', at40); await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(at40);
    });
    it('a recording that was already playing does not replace the account’s place, before or after the answer', async () => {
      for (const early of [true, false]) {
        const server = new FakeServer(); server.offline = early;
        server.rows.set('listening|gen', { kind: 'listening', key: 'gen', value: { trackIndex: 30, positionSeconds: 5, rate: 1 }, updatedAt: 1000, seq: ++server.seq });
        const sync = boot(server); const store = sync.listeningStore();
        if (early) await store.save('gen', { trackIndex: 0, positionSeconds: 9, rate: 1 });
        server.offline = false; await sync.sync();
        await store.save('gen', { trackIndex: 0, positionSeconds: 19, rate: 1 }); await sync.sync();
        expect(server.rows.get('listening|gen')!.value).toMatchObject({ trackIndex: 30 });
        expect(await store.load('gen')).toMatchObject({ trackIndex: 30 });
        await store.save('gen', { trackIndex: 31, positionSeconds: 1, rate: 1 }); await sync.sync();
        expect(server.rows.get('listening|gen')!.value).toMatchObject({ trackIndex: 31 });
      }
    });
    it('a recording started at a chosen chapter is saved, before or after the answer', async () => {
      const L = (trackIndex: number) => ({ trackIndex, positionSeconds: 4, rate: 1 });
      for (const early of [true, false]) {
        const server = new FakeServer(); server.push([{ kind: 'listening', key: 'p', value: L(30), updatedAt: 9500 }]); server.offline = early;
        const sync = boot(server); const store = sync.listeningStore();
        if (!early) await sync.sync();
        store.begun!('p'); await store.save('p', L(50));
        server.offline = false; await sync.sync(); await sync.sync();
        await store.save('p', L(51)); await sync.sync();
        expect(server.rows.get('listening|p')!.value).toEqual(L(51));
      }
    });
    it('an old unsent chosen chapter does not replace later listening elsewhere, and what loses is kept', async () => {
      const L = (trackIndex: number) => ({ trackIndex, positionSeconds: 4, rate: 1 });
      const server = new FakeServer(); server.offline = true; const kv = memoryKv(); let t = 1000;
      const first = boot(server, { kv, now: () => t }).listeningStore(); first.begun!('p'); await first.save('p', L(5));
      server.offline = false; server.push([{ kind: 'listening', key: 'p', value: L(60), updatedAt: 5000 }]); t = 9000;
      const next = boot(server, { kv, now: () => t }); await next.sync(); await next.sync();
      expect(server.rows.get('listening|p')!.value).toEqual(L(60));
      const store = next.listeningStore(); store.begun!('p'); await store.save('p', L(7)); await next.sync();
      expect(server.rows.get('listening|p')!.value).toEqual(L(7));
      // Chosen before the answer, over a place further on: that one is kept.
      const kv2 = memoryKv(); server.offline = true; server.rows.set('listening|p', { kind: 'listening', key: 'p', value: L(60), updatedAt: 5000, seq: ++server.seq });
      const other = boot(server, { kv: kv2, now: () => t }); other.listeningStore().begun!('p'); await other.listeningStore().save('p', L(5));
      server.offline = false; await other.sync(); await other.sync();
      expect(server.rows.get('listening|p')!.value).toEqual(L(5));
      expect(await other.earlierPlace('listening', 'p')).toMatchObject({ value: L(60) });
    });
    it('a tab opened during the wait does not go on showing a place another tab has settled', async () => {
      const server = new FakeServer(); server.offline = true; const kv = memoryKv(); let t = 9000;
      const a = boot(server, { kv, now: () => t }), b = boot(server, { kv, now: () => t });
      await a.positionStore().load('gen'); await a.positionStore().save('gen', { ...start, chapterIndex: 5 });
      expect(await b.positionStore().load('gen')).toMatchObject({ chapterIndex: 5 });
      server.offline = false; await a.sync(); t += 1000; await a.positionStore().save('gen', at40); await a.sync();
      await b.sync();
      expect(await b.positionStore().load('gen')).toMatchObject(at40);
    });
    it('a kept place passed by a waiting one is forgotten', async () => {
      const server = holding(); const kv = memoryKv();
      await kv.set('progress-sync:v1:a:earlier', JSON.stringify({ 'reading|gen': { kind: 'reading', key: 'gen', value: { ...start, chapterIndex: 20 }, updatedAt: 10 } }));
      const sync = boot(server, { kv }); await sync.sync(); expect(await sync.earlierPlace('reading', 'gen')).not.toBeNull();
      const again = boot(server, { kv }); server.offline = true; const places = again.positionStore(); await places.load('gen');
      await places.save('gen', at40); server.offline = false; await again.sync(); await places.save('gen', start);
      expect(await again.earlierPlace('reading', 'gen')).toBeNull();
    });
    it('a closed tab’s waiting place is sent by the tab that is still open, and a tab does not lose to its own', async () => {
      const server = new FakeServer(); server.offline = true; const kv = memoryKv(); let t = 9000;
      const a = boot(server, { kv, now: () => t }), b = boot(server, { kv, now: () => t }); await b.sync();
      await a.positionStore().load('gen'); await a.positionStore().save('gen', start);
      server.offline = false; await b.sync(); await b.sync();
      expect(server.rows.get('reading|gen')!.value).toMatchObject(start);
      t += 1000; await a.positionStore().save('gen', { ...start, chapterIndex: 2 }); await a.sync(); await a.sync();
      expect(server.rows.get('reading|gen')!.value).toMatchObject({ chapterIndex: 2 });
    });
    it('shown after a push whose pull failed, the place can still be read on from', async () => {
      const server = new FakeServer(); const kv = memoryKv(); let t = 500;
      server.offline = true;
      await boot(server, { kv, now: () => t, awaitAccount: false }).positionStore().save('gen', start);
      server.offline = false; put(server, at40, 5000); t = 9000;
      let pullDown = true;
      const real = transport(server, { account: 'a' });
      const sync = boot(server, { kv, now: () => t, transport: { ...real, pull: (c: string | null) => pullDown ? Promise.reject(new Error('down')) : real.pull(c) } });
      const heard: SyncRecord[] = []; sync.subscribe((r) => heard.push(...r));
      await sync.sync();
      expect(heard.map((r) => r.value)).toEqual([at40]);
      sync.placeSeen('gen');
      await sync.positionStore().save('gen', { ...at40, chapterIndex: 43 });
      pullDown = false; await sync.sync(); await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toMatchObject({ chapterIndex: 43 });
    });
    it('two tabs keep each other’s waiting places', async () => {
      const server = new FakeServer(); server.offline = true; const kv = memoryKv();
      const a = boot(server, { kv }), b = boot(server, { kv });
      await a.positionStore().load('gen'); await b.positionStore().load('exo');
      await a.positionStore().save('gen', start); await b.positionStore().save('exo', start);
      expect((await boot(server, { kv }).list('reading')).map((r) => r.key).sort()).toEqual(['exo', 'gen']);
    });
    it('a waiting place survives closing the page, and is sent when the account has none', async () => {
      const server = new FakeServer(); server.offline = true; const kv = memoryKv();
      await boot(server, { kv }).positionStore().save('gen', start);
      const next = boot(server, { kv });
      expect(await next.positionStore().load('gen')).toEqual(start);
      expect((await next.list('reading')).map((r) => r.key)).toEqual(['gen']);
      server.offline = false; await next.sync(); await next.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(start);
    });
    it('waits as well while the settings have not said that places are kept, and for a recording', async () => {
      const server = holding(); const who = { account: null as string | null };
      const sync = boot(server, { transport: transport(server, who) });
      put(server, { trackIndex: 30, positionSeconds: 5, rate: 1 } as never, 1000, 'listening');
      await sync.positionStore().save('gen', start);
      await sync.listeningStore().save('gen', { trackIndex: 0, positionSeconds: 9, rate: 1 });
      who.account = 'a';
      await sync.sync(); await sync.sync();
      expect(server.rows.get('reading|gen')!.value).toEqual(genesis512);
      expect(server.rows.get('listening|gen')!.value).toMatchObject({ trackIndex: 30 });
    });
    it('a record the server keeps refusing for now does not start one sync after another', async () => {
      const server = new FakeServer(); let pushes = 0;
      const t = transport(server, { account: 'a' });
      for (const awaitAccount of [true, false]) {
        pushes = 0;
        const sync = boot(server, { awaitAccount, pushDelayMs: 10, transport: { ...t, push: async () => { pushes += 1; return { records: [], rejected: [{ kind: 'course', key: 'foundation.1', reason: 'unknown kind' }] }; } } });
        await sync.set('course', 'foundation.1', { completed: true });
        await new Promise((r) => setTimeout(r, 200));
        expect(pushes).toBe(1);
      }
    });
    it('is saved at once without the option (phones)', async () => {
      const server = holding(); server.offline = true;
      const sync = boot(server, { awaitAccount: false });
      await sync.positionStore().save('gen', start);
      expect((await sync.get('reading', 'gen'))!.value).toEqual(start);
    });
  });
  it('a book the server refused does not stay on the shelf', async () => {
    const server = new FakeServer(); server.refuse.add('bk_x');
    const sync = new ProgressSync({ kv: memoryKv(), transport: transport(server, { account: 'a' }), pushDelayMs: 0 });
    const heard: SyncRecord[] = []; sync.subscribe((r) => heard.push(...r));
    await sync.addToLibrary('bk_x');
    await sync.sync();
    expect(await sync.library()).toEqual([]);
    expect(heard).toContainEqual(expect.objectContaining({ kind: 'library', key: 'bk_x', value: null }));
  });
  it('keeps course visits and completions locally, adopts a guest once, and restores the module and its place on another device', async () => {
    const server = new FakeServer();
    const guest = { account: null as string | null };
    const kv = memoryKv();
    const clock = at(1000);
    const modules = Array.from({ length: 6 }, (_, n) => ({ id: `foundation.${n + 1}` }));
    const summary = async (store: ProgressSync) => courseProgress(modules, courseActivity(await store.list('course'), await store.list('reading')));
    const a = new ProgressSync({ kv, transport: transport(server, guest), now: clock.now, pushDelayMs: 0 });
    expect(await summary(a)).toMatchObject({ ordinal: 1, total: 6, started: false, completed: new Set() });

    await a.set('course', 'foundation.1', { completed: true });
    await a.set('course', 'foundation.2', { completed: true });
    clock.tick();
    await a.set('course', 'foundation.3', { completed: false });
    const place = { chapterIndex: 0, pageIndex: 3, offsetPct: 38, anchor: { editionRevisionId: 'course-rev', path: 'L3.4' } };
    await a.positionStore().save('lesson:foundation.3', place);
    await a.set('course', 'different-course.1', { completed: true });
    const restarted = new ProgressSync({ kv, transport: transport(server, guest), now: clock.now, pushDelayMs: 0 });
    const expected = { ordinal: 3, total: 6, started: true, completed: new Set(['foundation.1', 'foundation.2']) };
    expect(await summary(restarted)).toMatchObject(expected);
    expect(await restarted.positionStore().load('lesson:foundation.3')).toEqual(place);

    guest.account = 'learner';
    await restarted.sync();
    const b = new ProgressSync({ kv: memoryKv(), transport: transport(server, guest), now: clock.now, pushDelayMs: 0 });
    expect(await b.positionStore().load('lesson:foundation.3')).toEqual(place);
    expect(await summary(b)).toMatchObject(expected);
    clock.tick();
    await b.set('course', 'foundation.6', { completed: false });
    expect(await summary(b)).toMatchObject({ ordinal: 6, completed: expected.completed });
    await b.set('course', 'foundation.6', { completed: true });
    expect(await summary(b)).toMatchObject({ ordinal: 3 });
    for (const id of ['foundation.3', 'foundation.4', 'foundation.5']) await b.set('course', id, { completed: true });
    expect(await summary(b)).toMatchObject({ ordinal: 6, total: 6, current: null, completed: new Set(modules.map(({ id }) => id)) });
    guest.account = null;
    expect(await summary(restarted)).toMatchObject({ started: false, completed: new Set() });
    expect(await restarted.positionStore().load('lesson:foundation.3')).toBeNull();
  });

  describe('a place read signed out meets the account’s place at sign-in', () => {
    const near = { chapterIndex: 0, offsetPct: 12, pageIndex: 1 }, far = { chapterIndex: 0, offsetPct: 80, pageIndex: 6 };
    const key = 'lesson:foundation.3', id = `reading|${key}`;
    const meet = async (guest: { value: typeof near; at: number }, account: { value: typeof near; at: number }, extra = {}) => {
      const server = new FakeServer(); server.push([{ kind: 'reading', key, value: account.value, updatedAt: account.at }]);
      const who = { account: null as string | null }; const kv = memoryKv(); const clock = at(guest.at);
      const boot = () => new ProgressSync({ kv, transport: transport(server, who), now: clock.now, pushDelayMs: 0, loadTimeoutMs: 20, ...(who.account ? extra : {}) });
      await boot().positionStore().save(key, guest.value);
      who.account = 'learner'; clock.tick(100000);
      return { server, sync: boot(), boot, clock };
    };
    for (const awaitAccount of [false, true]) describe(awaitAccount ? 'website' : 'phone', () => {
      it('the newer one wins; the account’s place further on is kept', async () => {
        const { server, sync, boot } = await meet({ value: near, at: 5000 }, { value: far, at: 1000 }, { awaitAccount });
        await sync.sync();
        expect(server.rows.get(id)).toMatchObject({ value: near, updatedAt: 5000 });
        expect(await boot().earlierPlace('reading', key)).toMatchObject({ value: far, updatedAt: 1000 });
      });
      it('an older one never replaces the account’s, and is kept when it was further on', async () => {
        const { server, sync, boot } = await meet({ value: far, at: 1000 }, { value: near, at: 5000 }, { awaitAccount });
        expect(await sync.positionStore().load(key)).toEqual(near);
        expect(server.rows.get(id)).toMatchObject({ value: near, updatedAt: 5000 });
        expect(await boot().earlierPlace('reading', key)).toMatchObject({ value: far });
      });
      it('a place that was not further on is not kept', async () => {
        const { sync } = await meet({ value: far, at: 5000 }, { value: near, at: 1000 }, { awaitAccount });
        await sync.sync();
        expect(await sync.earlierPlace('reading', key)).toBeNull();
      });
      it('waits on the device while the account cannot be reached, shown meanwhile, and joins later', async () => {
        const { server, sync, boot } = await meet({ value: near, at: 5000 }, { value: far, at: 1000 }, { awaitAccount });
        server.offline = true;
        expect(await sync.positionStore().load(key)).toEqual(near);
        server.offline = false;
        const later = boot(); await later.sync();
        expect(server.rows.get(id)).toMatchObject({ value: near });
        expect(await later.earlierPlace('reading', key)).toMatchObject({ value: far });
      });
      it('read on before the account answered: the later place counts, the account’s further one is kept', async () => {
        const { server, sync, clock } = await meet({ value: near, at: 5000 }, { value: far, at: 1000 }, { awaitAccount });
        server.offline = true;
        await sync.positionStore().load(key);
        clock.tick();
        const on = { ...near, offsetPct: 30, pageIndex: 2 };
        await sync.positionStore().save(key, on);
        server.offline = false; await sync.sync(); await sync.sync();
        expect(server.rows.get(id)).toMatchObject({ value: on });
        expect(await sync.earlierPlace('reading', key)).toMatchObject({ value: far });
      });
      it('is forgotten once passed, and another tab does not erase it', async () => {
        const { sync, boot } = await meet({ value: near, at: 5000 }, { value: far, at: 1000 }, { awaitAccount });
        const other = boot(); await other.list('reading');
        await sync.sync(); await other.addToLibrary('bk_x');
        expect(await boot().earlierPlace('reading', key)).toMatchObject({ value: far });
        const store = sync.positionStore(); await store.load(key);
        await store.save(key, { ...far, offsetPct: 95 }); await sync.sync(); await store.save(key, near);
        expect(await sync.earlierPlace('reading', key)).toBeNull();
      });
      it('read on signed in before the guest place joined: the later reading counts', async () => {
        const server = new FakeServer(); const who = { account: null as string | null }; const kv = memoryKv(); const clock = at(5000);
        await new ProgressSync({ kv, transport: transport(server, who), now: clock.now, pushDelayMs: 0 }).positionStore().save(key, near);
        const sync = new ProgressSync({ kv, transport: transport(server, who), localOwner: 'learner', now: clock.now, pushDelayMs: 0, loadTimeoutMs: 20, awaitAccount });
        const store = sync.positionStore(); clock.tick(); await store.load(key); await store.save(key, far);
        who.account = 'learner'; await sync.sync(); await sync.sync();
        expect(server.rows.get(id)).toMatchObject({ value: far });
      });
      it('keeps the furthest of several, and recordings the same way', async () => {
        const server = new FakeServer(); const who = { account: null as string | null }; const kv = memoryKv(); const clock = at(5000);
        const heard = { trackIndex: 0, positionSeconds: 9, rate: 1 }, far2 = { trackIndex: 2, positionSeconds: 1, rate: 1 };
        server.push([{ kind: 'listening', key: 'p', value: far2, updatedAt: 1000 }]);
        const boot = () => new ProgressSync({ kv, transport: transport(server, who), now: clock.now, pushDelayMs: 0, awaitAccount: awaitAccount && !!who.account });
        await boot().listeningStore().save('p', heard);
        who.account = 'learner'; await boot().sync();
        who.account = null; clock.tick();
        await boot().listeningStore().save('p', { ...heard, positionSeconds: 4 });
        who.account = 'learner'; const last = boot(); await last.sync();
        expect(server.rows.get('listening|p')).toMatchObject({ value: { ...heard, positionSeconds: 4 } });
        expect(await last.earlierPlace('listening', 'p')).toMatchObject({ value: far2 });
      });
    });
  });

  describe('listening offline: an older place never replaces a newer one', () => {
    const at = (trackIndex: number, positionSeconds: number) => ({ trackIndex, positionSeconds, rate: 1 });
    const holding = () => { const server = new FakeServer(); server.push([{ kind: 'listening', key: 'gen', value: at(3, 600), updatedAt: 1000 }]); return server; };
    const phone = (server: FakeServer, kv = memoryKv(), now = () => 9000) => new ProgressSync({ kv, transport: transport(server, { account: 'a' }), localOwner: 'a', now, pushDelayMs: 0, loadTimeoutMs: 20 });
    const kept = (server: FakeServer) => server.rows.get('listening|gen')!.value;

    it('a recording opened offline with no saved place never moves the account’s place back, then or later in the session', async () => {
      const server = holding(); server.offline = true;
      const sync = phone(server); const places = sync.listeningStore();
      expect(await places.load('gen')).toBeNull();
      await places.save('gen', at(0, 30));
      server.offline = false;
      expect((await sync.sync()).ok).toBe(true);
      expect(kept(server)).toEqual(at(3, 600));
      await places.save('gen', at(0, 90));
      await sync.sync();
      expect(kept(server)).toEqual(at(3, 600));
      expect(await places.load('gen')).toEqual(at(3, 600));
      // Opened at the account's place, the listener may go back.
      await places.save('gen', at(1, 5));
      await sync.sync();
      expect(kept(server)).toEqual(at(1, 5));
    });
    it('it does move the place on, and counts normally from there', async () => {
      const server = holding(); server.offline = true;
      const sync = phone(server); const places = sync.listeningStore();
      await places.load('gen');
      await places.save('gen', at(4, 10));
      server.offline = false;
      await sync.sync();
      expect(kept(server)).toEqual(at(4, 10));
      await places.save('gen', at(2, 0));
      await sync.sync();
      expect(kept(server)).toEqual(at(2, 0));
    });
    it('is remembered when the app is closed and opened again, still offline', async () => {
      const server = holding(); server.offline = true; const kv = memoryKv();
      await phone(server, kv).listeningStore().load('gen');
      const first = phone(server, kv).listeningStore();
      await first.load('gen'); await first.save('gen', at(0, 30));
      const again = phone(server, kv); const places = again.listeningStore();
      expect(await places.load('gen')).toEqual(at(0, 30));
      await places.save('gen', at(0, 60));
      server.offline = false;
      await again.sync();
      expect(kept(server)).toEqual(at(3, 600));
    });
    it('an answer that comes after the recording opened is not replaced by it', async () => {
      const server = holding(); const sync = phone(server); const places = sync.listeningStore();
      let let_go = () => {};
      const pull = server.pull.bind(server);
      server.pull = async (c) => { await new Promise<void>((r) => { let_go = r; }); return pull(c); };
      expect(await places.load('gen')).toBeNull(); // the server was too slow
      server.pull = pull; let_go(); await sync.sync();
      await places.save('gen', at(0, 30));
      await sync.sync();
      expect(kept(server)).toEqual(at(3, 600));
    });
    it('with no place in the account, what was heard offline is saved, going back included', async () => {
      const server = new FakeServer(); server.offline = true;
      const sync = phone(server); const places = sync.listeningStore();
      await places.load('gen'); await places.save('gen', at(1, 30)); await places.save('gen', at(0, 5));
      server.offline = false;
      await sync.sync();
      expect(kept(server)).toEqual(at(0, 5));
      await places.save('gen', at(0, 2)); await sync.sync();
      expect(kept(server)).toEqual(at(0, 2));
    });
    it('a chapter chosen offline counts, further back or not', async () => {
      const server = holding(); server.offline = true;
      const sync = phone(server); const places = sync.listeningStore();
      await places.load('gen'); places.begun!('gen');
      await places.save('gen', at(1, 0));
      server.offline = false;
      await sync.sync();
      expect(kept(server)).toEqual(at(1, 0));
    });
    it('a place going back while the first is being sent is kept', async () => {
      const server = new FakeServer(); server.offline = true;
      const sync = phone(server); const places = sync.listeningStore();
      await places.load('gen'); await places.save('gen', at(1, 30));
      server.offline = false;
      const push = server.push.bind(server);
      server.push = async (r) => { const answer = await push(r); server.push = push; await places.save('gen', at(0, 5)); return answer; };
      await sync.sync(); await sync.sync();
      expect(kept(server)).toEqual(at(0, 5));
    });
    it('a newer save here is not lost when the server corrects the time of the one before (a slow device clock)', async () => {
      const server = new FakeServer(); const sync = phone(server); const places = sync.listeningStore();
      await places.load('gen'); await places.save('gen', at(1, 30));
      const push = server.push.bind(server);
      server.push = async (r) => { const answer = await push(r.map((x) => ({ ...x, updatedAt: 50_000 }))); server.push = push; await places.save('gen', at(1, 40)); return answer; };
      await sync.sync();
      expect((await sync.get('listening', 'gen'))!.value).toEqual(at(1, 40));
      await sync.sync();
      expect(kept(server)).toEqual(at(1, 40));
    });
    it('a player rebuilt after a restart, which never asks for the place, does not move the account back either', async () => {
      const server = holding(); server.offline = true; const kv = memoryKv();
      const first = phone(server, kv).listeningStore();
      await first.load('gen'); await first.save('gen', at(0, 30));
      const again = phone(server, kv); await again.listeningStore().save('gen', at(0, 60));
      server.offline = false;
      await again.sync(); await again.listeningStore().save('gen', at(0, 90)); await again.sync();
      expect(kept(server)).toEqual(at(3, 600));
      // Nor in the start after that, when the account's place is on the phone but was never shown.
      const third = phone(server, kv); await third.listeningStore().save('gen', at(0, 120)); await third.sync();
      expect(kept(server)).toEqual(at(3, 600));
      expect(await third.listeningStore().load('gen')).toEqual(at(3, 600));
      await third.listeningStore().save('gen', at(0, 5)); await third.sync();
      expect(kept(server)).toEqual(at(0, 5));
    });
    it('a player put away where it stood, after the account has moved on, saves nothing; listening on does', async () => {
      const server = new FakeServer(); const kv = memoryKv(); let clock = 9000;
      const sync = phone(server, kv, () => clock); const places = sync.listeningStore();
      await places.load('gen'); await places.save('gen', at(0, 300)); await sync.sync();
      server.push([{ kind: 'listening', key: 'gen', value: at(2, 600), updatedAt: 20_000 }]);
      server.push([{ kind: 'listening', key: 'gen', value: at(2, 700), updatedAt: 21_000 }]);
      await sync.sync(); clock = 30_000;
      await places.save('gen', at(0, 300)); await sync.sync();
      expect(kept(server)).toEqual(at(2, 700));
      // The app is started again: the player is rebuilt from its own record, and nobody asked for the place.
      const again = phone(server, kv, () => clock);
      await again.listeningStore().save('gen', at(0, 302)); await again.sync();
      expect(kept(server)).toEqual(at(2, 700));
      // An hour heard from there is the newest listening there is.
      await again.listeningStore().save('gen', at(0, 330)); await again.sync();
      expect(kept(server)).toEqual(at(0, 330));
    });
    it('a website tab paused at an older place and put away saves nothing; listening on does', async () => {
      const server = new FakeServer(); let clock = 9000;
      const sync = new ProgressSync({ kv: memoryKv(), transport: transport(server, { account: 'a' }), localOwner: 'a', now: () => clock, pushDelayMs: 0, loadTimeoutMs: 20, awaitAccount: true });
      const places = sync.listeningStore();
      await sync.sync(); await places.load('gen'); await places.save('gen', at(1, 0)); await sync.sync();
      server.push([{ kind: 'listening', key: 'gen', value: at(3, 600), updatedAt: 20_000 }]);
      await sync.sync(); clock = 30_000;
      await places.save('gen', at(1, 0)); await sync.sync();
      expect(kept(server)).toEqual(at(3, 600));
      await places.save('gen', at(1, 60)); await sync.sync();
      expect(kept(server)).toEqual(at(1, 60));
    });
    it('a chapter chosen after the account’s place arrived counts', async () => {
      const server = holding(); server.offline = true;
      const sync = phone(server); const places = sync.listeningStore();
      await places.load('gen'); await places.save('gen', at(0, 30));
      server.offline = false; await sync.sync();
      places.begun!('gen'); await places.save('gen', at(1, 0)); await sync.sync();
      expect(kept(server)).toEqual(at(1, 0));
    });
    it('names the account’s place it was reached from, so no clock can make it the older one', async () => {
      const server = new FakeServer(); server.push([{ kind: 'listening', key: 'gen', value: at(3, 600), updatedAt: 50_000 }]);
      const sent: SyncRecord[] = []; const push = server.push.bind(server); server.push = (r) => { sent.push(...r); return push(r); };
      const sync = phone(server); const places = sync.listeningStore(); // its clock is slow: 9000
      expect(await places.load('gen')).toEqual(at(3, 600));
      server.offline = true;
      await places.save('gen', at(4, 1)); await places.save('gen', at(4, 100));
      server.offline = false; await sync.sync();
      expect(sent).toEqual([{ kind: 'listening', key: 'gen', value: at(4, 100), updatedAt: 50_002, reachedAt: 9000, follows: 50_000 }]);
    });
    it('a place still to be sent is not dropped here for its time: the server judges it', async () => {
      const server = holding(); server.push([{ kind: 'listening', key: 'exo', value: at(2, 0), updatedAt: 50_000 }]); server.offline = true;
      const kv = memoryKv();
      await kv.set('progress-sync:v1:a', JSON.stringify({ records: { 'listening|exo': { kind: 'listening', key: 'exo', value: at(4, 10), updatedAt: 9000, reachedAt: 9000 } }, dirty: ['listening|exo'], cursor: null }));
      const sync = phone(server, kv); const places = sync.listeningStore();
      await places.load('gen'); await places.save('gen', at(0, 30)); // this one makes the phone ask first
      const sent: SyncRecord[] = []; const push = server.push.bind(server); server.push = (r) => { sent.push(...r); return push(r); };
      server.offline = false; await sync.sync();
      expect(sent.map((r) => r.key)).toEqual(['exo']);
    });
    it('going back counts when the answer to the place before it was lost', async () => {
      const server = new FakeServer(); server.offline = true;
      const sync = phone(server); const places = sync.listeningStore();
      await places.load('gen'); await places.save('gen', at(1, 900));
      server.offline = false;
      const push = server.push.bind(server);
      server.push = (r) => { push(r); server.push = push; throw new Error('The connection was lost.'); };
      expect((await sync.sync()).ok).toBe(false);
      await places.save('gen', at(0, 5)); await sync.sync(); await sync.sync();
      expect(kept(server)).toEqual(at(0, 5));
    });
    it('says how long ago the place was reached and that none was found, worked out when it is sent; other kinds are sent as before', async () => {
      const bodies: Array<{ records: Array<Record<string, unknown>> }> = []; let online = false; let clock = 100_000;
      const fetchFake = (async (_url: string, init: RequestInit) => {
        if (!online) throw new TypeError('Network request failed');
        if (init.method !== 'PUT') return { ok: true, status: 200, json: async () => ({ data: { records: [], cursor: '1' } }) } as Response;
        const body = JSON.parse(String(init.body)); bodies.push(body);
        // An old server: it knows nothing of the added fields and answers in the old shape.
        return { ok: true, status: 200, json: async () => ({ data: { records: body.records.map(({ kind, key, value, updated_at }: Record<string, unknown>) => ({ kind, key, value, updated_at })), rejected: [], cursor: '2' } }) } as Response;
      }) as unknown as typeof fetch;
      const now = () => clock;
      const sync = new ProgressSync({ kv: memoryKv(), localOwner: 'a', now, pushDelayMs: 0, loadTimeoutMs: 20,
        transport: httpProgressTransport({ baseUrl: 'http://dev', appKey: 'aquinas', session: () => ({ accountId: 'a', token: 't' }), fetch: fetchFake, now }) });
      const places = sync.listeningStore();
      await places.load('gen'); await places.save('gen', at(0, 30)); await sync.set('reading', 'gen', genesis512);
      clock += 7_200_900; online = true;
      expect((await sync.sync()).ok).toBe(true);
      expect(bodies[0].records).toEqual([
        { kind: 'listening', key: 'gen', value: at(0, 30), updated_at: 100_000, reached_seconds_ago: 7200, began_without_saved_place: true },
        { kind: 'reading', key: 'gen', value: genesis512, updated_at: 100_000 },
      ]);
      clock = 50_000; // the clock was put back
      await places.save('gen', at(0, 40)); clock = 40_000; await sync.sync();
      expect(bodies[1].records).toEqual([{ kind: 'listening', key: 'gen', value: at(0, 40), updated_at: 100_001, reached_seconds_ago: 0, follows_updated_at: 100_000 }]);
    });
    it('places stored by the version before this one are sent as they were', async () => {
      const kv = memoryKv(); const server = new FakeServer();
      await kv.set('progress-sync:v1:a', JSON.stringify({ records: { 'listening|gen': { kind: 'listening', key: 'gen', value: at(2, 2), updatedAt: 5 } }, dirty: ['listening|gen'], cursor: null }));
      const sent: SyncRecord[] = []; const push = server.push.bind(server);
      server.push = (r) => { sent.push(...r); return push(r); };
      await phone(server, kv).sync();
      expect(sent).toStrictEqual([{ kind: 'listening', key: 'gen', value: at(2, 2), updatedAt: 5 }]);
    });
  });

  it('keeps an older offline module completion when a newer visit from another device synced first', async () => {
    const server = new FakeServer();
    const account = { account: 'learner' };
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, account), now: () => 5000, pushDelayMs: 0 });
    const b = new ProgressSync({ kv: memoryKv(), transport: transport(server, account), now: () => 1000, pushDelayMs: 0 });
    await a.set('course', 'foundation.3', { completed: false });
    await a.sync();
    await b.set('course', 'foundation.3', { completed: true });
    await b.sync();
    await a.sync();
    expect(await a.get('course', 'foundation.3')).toMatchObject({ updatedAt: 5000, value: { completed: true } });
    await a.set('course', 'foundation.3', { completed: false });
    expect(await a.get('course', 'foundation.3')).toMatchObject({ updatedAt: 5000, value: { completed: true } });
    expect(parseSyncRecord({ kind: 'course', key: 'foundation.3', value: null, updatedAt: 5000 })).toBeNull();
    expect(parseSyncRecord({ kind: 'course', key: 'foundation/3', value: { completed: true }, updatedAt: 5000 })).toBeNull();
  });

  it('a place read on device A opens on device B at the same verse (anchor kept)', async () => {
    const server = new FakeServer(); const acct = { account: '42' };
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), pushDelayMs: 0 });
    const b = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), pushDelayMs: 0 });
    await a.positionStore().save('ec-genesis', genesis512);
    expect((await a.sync()).ok).toBe(true);
    expect(await b.positionStore().load('ec-genesis')).toEqual(genesis512);
  });

  it('audio places and library membership travel the same way', async () => {
    const server = new FakeServer(); const acct = { account: '42' };
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), pushDelayMs: 0 });
    const b = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), pushDelayMs: 0 });
    await a.listeningStore().save('ec-genesis:narration', { trackIndex: 4, positionSeconds: 42.5, rate: 1.25 });
    await a.addToLibrary('bk_genesis');
    await a.sync();
    expect(await b.listeningStore().load('ec-genesis:narration')).toEqual({ trackIndex: 4, positionSeconds: 42.5, rate: 1.25 });
    await b.sync();
    expect(await b.library()).toEqual(['bk_genesis']);
  });

  it('last write wins by updatedAt: an older write from a device with a slow clock loses, and that device takes the winner', async () => {
    const server = new FakeServer(); const acct = { account: '42' };
    const ca = at(10_000), cb = at(5_000);
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), now: ca.now, pushDelayMs: 0 });
    const b = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), now: cb.now, pushDelayMs: 0 });
    await a.set('reading', 'ec-genesis', genesis512); await a.sync();
    await b.set('reading', 'ec-genesis', { chapterIndex: 0, offsetPct: 0, pageIndex: 0, anchor: null }); // written "earlier"
    const seen: SyncRecord[][] = []; b.subscribe((c) => seen.push(c));
    await b.sync();
    expect((await b.get('reading', 'ec-genesis'))?.value).toEqual(genesis512);
    expect(seen.flat().map((r) => r.key)).toContain('ec-genesis');
  });

  it('a removal on one device beats an older add on another (tombstone)', async () => {
    const server = new FakeServer(); const acct = { account: '42' }; const clock = at(1_000);
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), now: clock.now, pushDelayMs: 0 });
    const b = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), now: clock.now, pushDelayMs: 0 });
    await a.addToLibrary('bk_enoch'); await a.sync();
    await b.sync(); clock.tick();
    await b.removeFromLibrary('bk_enoch'); await b.sync();
    await a.sync();
    expect(await a.library()).toEqual([]);
    expect((await a.get('library', 'bk_enoch'))?.value).toBeNull();
  });

  it('offline: the write is on the device at once, kept unsent, and goes when the network is back', async () => {
    const server = new FakeServer(); server.offline = true; const acct = { account: '42' }; const errors: unknown[] = [];
    const kv = memoryKv();
    const a = new ProgressSync({ kv, transport: transport(server, acct), pushDelayMs: 0, onError: (e) => errors.push(e) });
    await a.positionStore().save('ec-genesis', genesis512);
    expect(await a.positionStore().load('ec-genesis')).toEqual(genesis512); // answered from the device
    expect((await a.sync()).ok).toBe(false);
    expect(errors.length).toBeGreaterThan(0);
    // Survives an app restart: a new instance over the same storage still has it unsent.
    const again = new ProgressSync({ kv, transport: transport(server, acct), pushDelayMs: 0 });
    server.offline = false;
    expect(await again.sync()).toEqual({ ok: true, pushed: 1, pulled: 0 });
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(genesis512);
  });

  it('a slow server never holds up opening a book: load answers from the device after the timeout', async () => {
    const acct = { account: '42' };
    const hang: ProgressSyncTransport = { account: () => acct.account, pull: () => new Promise(() => {}), push: () => new Promise(() => {}) };
    const a = new ProgressSync({ kv: memoryKv(), transport: hang, pushDelayMs: 0, loadTimeoutMs: 50 });
    await a.set('reading', 'ec-genesis', genesis512);
    const t0 = Date.now();
    expect(await a.positionStore().load('ec-genesis')).toEqual(genesis512);
    expect(Date.now() - t0).toBeLessThan(1000);
    // and a write while the push hangs is not blocked either
    await a.set('reading', 'ec-genesis', { ...genesis512, offsetPct: 40 });
    expect((await a.get('reading', 'ec-genesis'))?.value?.offsetPct).toBe(40);
  });

  it('a place rewritten while its older copy is in flight stays unsent and goes next time', async () => {
    const server = new FakeServer(); const acct = { account: '42' }; const clock = at(1_000);
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    const slow: ProgressSyncTransport = { account: () => '42', pull: (c) => server.pull(c), push: async (r) => { await gate; return server.push(r); } };
    const a = new ProgressSync({ kv: memoryKv(), transport: slow, now: clock.now, pushDelayMs: 0 });
    await a.set('reading', 'ec-genesis', { chapterIndex: 4, offsetPct: 10, pageIndex: 1, anchor: null });
    const run = a.sync();
    await new Promise((r) => setTimeout(r, 5)); clock.tick();
    await a.set('reading', 'ec-genesis', genesis512);
    release(); await run;
    expect((await a.get('reading', 'ec-genesis'))?.value).toEqual(genesis512); // the newer local write survived the older answer
    await a.sync();
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(genesis512);
    void acct;
  });

  it('pushes a debounced write made during a pull once the pull finishes', async () => {
    const server = new FakeServer();
    let release!: () => void;
    let started!: () => void;
    let pushed!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const pulling = new Promise<void>((resolve) => { started = resolve; });
    const sent = new Promise<void>((resolve) => { pushed = resolve; });
    const sync = new ProgressSync({
      kv: memoryKv(), pushDelayMs: 10,
      transport: {
        account: () => '42',
        pull: async (cursor) => { started(); await gate; return server.pull(cursor); },
        push: async (records) => {
          const result = await server.push(records);
          pushed();
          return result;
        },
      },
    });
    void sync.sync();
    await pulling;
    await sync.positionStore().save('ec-genesis', genesis512);
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(server.rows.size).toBe(0);
    release();
    await sent;
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(genesis512);
  });

  it('places written while signed out move into the account on sign-in', async () => {
    const server = new FakeServer(); const who = { account: null as string | null };
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, who), pushDelayMs: 0 });
    await a.positionStore().save('ec-genesis', genesis512);
    expect(server.rows.size).toBe(0);
    who.account = '42';
    await a.sync();
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(genesis512);
    expect(await a.positionStore().load('ec-genesis')).toEqual(genesis512);
  });

  it('re-saving the same place is a no-op, so a stale place reopened offline never beats a newer one', async () => {
    const server = new FakeServer(); const acct = { account: '42' }; const clock = at(1_000);
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), now: clock.now, pushDelayMs: 0 });
    const b = new ProgressSync({ kv: memoryKv(), transport: transport(server, acct), now: clock.now, pushDelayMs: 0 });
    const old = { chapterIndex: 0, offsetPct: 0, pageIndex: 0, anchor: null };
    await b.set('reading', 'ec-genesis', old); await b.sync();
    clock.tick();
    await a.sync(); await a.set('reading', 'ec-genesis', genesis512); await a.sync();
    clock.tick();
    server.offline = true;
    // B opens the book offline: the reader restores its old place and reports it again.
    const first = await b.get('reading', 'ec-genesis');
    const again = await b.set('reading', 'ec-genesis', old);
    expect(again.updatedAt).toBe(first!.updatedAt);
    server.offline = false;
    await b.sync();
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(genesis512);
    expect((await b.get('reading', 'ec-genesis'))?.value).toEqual(genesis512);
  });

  it('a record the server refuses is settled (never resent forever) and reported', async () => {
    const server = new FakeServer(); server.refuse.add('bad-book'); const errors: unknown[] = [];
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, { account: '42' }), pushDelayMs: 0, onError: (e) => errors.push(e) });
    await a.set('reading', 'bad-book', genesis512);
    await a.sync();
    expect(String(errors[0])).toContain('bad-book');
    expect(await a.sync()).toEqual({ ok: true, pushed: 0, pulled: 0 });
  });

  it('the push is debounced after a write', async () => {
    jest.useFakeTimers();
    try {
      const server = new FakeServer();
      const a = new ProgressSync({ kv: memoryKv(), transport: transport(server, { account: '42' }), pushDelayMs: 1500 });
      await a.set('reading', 'ec-genesis', genesis512);
      expect(server.rows.size).toBe(0);
      await jest.advanceTimersByTimeAsync(1600);
      expect(server.rows.get('reading|ec-genesis')?.value).toEqual(genesis512);
    } finally { jest.useRealTimers(); }
  });

  it('refuses invalid values, and drops invalid records from storage or the server', async () => {
    const a = new ProgressSync({ kv: memoryKv(), transport: transport(new FakeServer(), { account: null }) });
    await expect(a.set('reading', 'ec-genesis', { chapterIndex: -1, offsetPct: 0, pageIndex: 0 })).rejects.toThrow();
    await expect(a.set('reading', 'has space', genesis512)).rejects.toThrow();
    await expect(a.set('listening', 'p', { trackIndex: 0, positionSeconds: 1, rate: 9 })).rejects.toThrow();
    expect(parseSyncRecord({ kind: 'reading', key: 'x', value: { ...genesis512, anchor: { editionRevisionId: 'r', path: '<b>' } }, updatedAt: 1 })).toBeNull();
    expect(parseSyncRecord({ kind: 'nope', key: 'x', value: null, updatedAt: 1 })).toBeNull();
    expect(parseSyncRecord({ kind: 'library', key: 'x', value: null, updatedAt: 1 })).toEqual({ kind: 'library', key: 'x', value: null, updatedAt: 1 });
  });

  it('httpProgressTransport speaks the server shape: X-App, bearer token, snake_case envelope', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchFake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const body = init.method === 'PUT'
        ? { data: { records: [{ kind: 'reading', key: 'ec-genesis', value: genesis512, updated_at: 7 }], rejected: [], cursor: '9' } }
        : { data: { records: [{ kind: 'listening', key: 'p', value: { trackIndex: 0, positionSeconds: 3, rate: 1 }, updated_at: 8 }, { kind: 'reading', key: 'bad key', value: null, updated_at: 1 }], cursor: '9' } };
      return { ok: true, status: 200, json: async () => body } as Response;
    }) as unknown as typeof fetch;
    const t = httpProgressTransport({ baseUrl: 'http://dev', appKey: 'ethiopiancanon', session: () => ({ accountId: '42', token: 'tok' }), fetch: fetchFake });
    expect(t.account()).toBe('42');
    const pushed = await t.push([{ kind: 'reading', key: 'ec-genesis', value: genesis512, updatedAt: 7 }]);
    expect(pushed.records[0].updatedAt).toBe(7);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ records: [{ kind: 'reading', key: 'ec-genesis', value: genesis512, updated_at: 7 }] });
    expect((calls[0].init.headers as Record<string, string>)['X-App']).toBe('ethiopiancanon');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const pulled = await t.pull('5');
    expect(calls[1].url).toBe('http://dev/api/sync/progress?since=5');
    expect(pulled.records).toHaveLength(1); // the invalid one is dropped
    expect(pulled.cursor).toBe('9');
  });
});

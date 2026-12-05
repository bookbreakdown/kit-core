/** Where the session token lives. The host picks secure storage (native) or localStorage (web). */
export interface SessionStorage { get(): Promise<string | null>; set(token: string): Promise<void>; clear(): Promise<void> }

export interface GuardedSession {
  generation(): number;
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
  /** Clear only if no other change happened since `expected` and the stored token is still `token`. Returns the new generation or false. */
  clearIfCurrent(token: string, expected: number): Promise<number | false>;
}

/** Serial token mutations plus an in-process generation guard for late unauthorized responses. */
export function guardedSession(storage: SessionStorage): GuardedSession {
  let serial: Promise<unknown> = Promise.resolve();
  let generation = 0;
  function enqueue<T>(fn: () => Promise<T>): Promise<T> { const next = serial.then(fn, fn); serial = next; return next; }
  return {
    generation: () => generation,
    get: () => enqueue(storage.get),
    set: (token: string) => { generation++; return enqueue(() => storage.set(token)); },
    clear: () => { generation++; return enqueue(storage.clear); },
    clearIfCurrent: (token: string, expected: number): Promise<number | false> => {
      if (generation !== expected) return Promise.resolve(false);
      const reserved = ++generation;
      return enqueue(async () => { if (await storage.get() !== token) return false; await storage.clear(); return reserved; });
    },
  };
}

/** The shape of `expo-secure-store` the host passes in (the package takes no native dependency). */
export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/** Native: the token in the device keychain/keystore under the host's storage name. */
export function secureStoreSession(key: string, store: SecureStoreLike): SessionStorage {
  return { get: () => store.getItemAsync(key), set: (t) => store.setItemAsync(key, t), clear: () => store.deleteItemAsync(key) };
}

/** Web: the token in localStorage. A blocked storage (private mode) behaves as signed out, never throws. */
export function localStorageSession(key: string, storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): SessionStorage {
  return {
    async get() { try { return storage?.getItem(key) ?? null; } catch { return null; } },
    async set(token) { try { storage?.setItem(key, token); } catch { /* storage blocked */ } },
    async clear() { try { storage?.removeItem(key); } catch { /* storage blocked */ } },
  };
}

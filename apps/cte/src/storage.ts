import type { KvLike, SessionStorage } from '@libraryofages/auth';

/**
 * Platform storage for the CTE host. Web: localStorage under the vertical's prefix. Phone: one JSON file in the app's
 * private documents directory (expo-file-system, already a kit dependency through downloads).
 * Spec amended (G5): the phone keeps the session in the app's private files for the dev builds; the store build
 * (G6b, with EAS) swaps in a secure-store adapter through `secureStoreSession` with no shell change.
 */
export function webKv(prefix: string): KvLike {
  return {
    get: async (k) => window.localStorage.getItem(`${prefix}${k}`),
    set: async (k, v) => window.localStorage.setItem(`${prefix}${k}`, v),
    del: async (k) => window.localStorage.removeItem(`${prefix}${k}`),
  };
}

type FsModule = typeof import('expo-file-system');
const fs = (): FsModule => require('expo-file-system') as FsModule;

function jsonFile(name: string) {
  let cache: Record<string, string> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  const file = () => { const { File, Paths } = fs(); return new File(Paths.document, name); };
  const load = async (): Promise<Record<string, string>> => {
    if (cache) return cache;
    const f = file();
    try { cache = f.exists ? (JSON.parse(await f.text()) as Record<string, string>) : {}; } catch { cache = {}; }
    return cache;
  };
  const save = () => { const f = file(); if (!f.exists) f.create(); f.write(JSON.stringify(cache ?? {})); };
  const serial = <T,>(op: () => Promise<T>): Promise<T> => { const next = chain.then(op, op); chain = next.catch(() => {}); return next; };
  return {
    get: (k: string) => serial(async () => (await load())[k] ?? null),
    set: (k: string, v: string) => serial(async () => { (await load())[k] = v; save(); }),
    del: (k: string) => serial(async () => { delete (await load())[k]; save(); }),
  };
}

export function fileKv(name: string): KvLike {
  return jsonFile(name);
}

export function fileSession(name: string): SessionStorage {
  const f = jsonFile(`${name}.json`);
  return { get: () => f.get('token'), set: (t) => f.set('token', t), clear: () => f.del('token') };
}

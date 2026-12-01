import type { KvLike } from './types';

export interface TrustedDevice { get(): Promise<string | null>; remember(token: string): Promise<void>; forget(): Promise<void> }

/** The "remember this device" token the server issued after a finished second step. Sent as X-Trusted-Device. */
export function createTrustedDevice(kv: KvLike, key = 'tf:trusted-device'): TrustedDevice {
  let cached: string | null | undefined;
  return {
    async get() { if (cached === undefined) cached = await kv.get(key).catch(() => null); return cached; },
    async remember(token) { cached = token; await kv.set(key, token).catch(() => {}); },
    async forget() { cached = null; await kv.del(key).catch(() => {}); },
  };
}

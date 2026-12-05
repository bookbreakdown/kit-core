import type { BundleStorage, WriteResult } from './storage/BundleStorage';

/**
 * The one place in the kit that moves bytes from a URL: the host supplied the URL through its
 * manifest; this streams the response body into storage under `key`.
 */
export async function transfer(url: string, storage: BundleStorage, key: string, expectedBytes: number, onProgress?: (bytes: number) => void, signal?: AbortSignal, headers?: Record<string, string> | null): Promise<WriteResult> {
  // Headers only when the host gives some (one-app G5: the content API needs X-App and the session); otherwise the same call as before.
  const res = await fetch(url, headers ? { signal, headers } : { signal });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} for ${key}`), { status: res.status });
  if (!res.body) throw new Error(`no body for ${key}`);
  return storage.writeStream(key, res.body, expectedBytes, onProgress, signal);
}

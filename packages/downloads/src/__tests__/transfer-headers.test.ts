import { transfer } from '../transfer';
import type { BundleStorage } from '../storage';

/** One-app G5: a host may give headers for a file's request (the content API needs X-App); without them the call is unchanged. */
const storage = { writeStream: jest.fn(async () => ({ bytes: 3, sha256: null })) } as unknown as BundleStorage;
const body = {} as ReadableStream;

test('without headers the request is exactly as before', async () => {
  const f = jest.fn(async () => ({ ok: true, status: 200, body }));
  (global as { fetch: unknown }).fetch = f;
  await transfer('https://api.test/doc', storage, 'k', 3);
  expect(f).toHaveBeenCalledWith('https://api.test/doc', { signal: undefined });
});

test("with the host's headers they are sent on the file's request", async () => {
  const f = jest.fn(async () => ({ ok: true, status: 200, body }));
  (global as { fetch: unknown }).fetch = f;
  await transfer('https://api.test/doc', storage, 'k', 3, undefined, undefined, { 'X-App': 'seventhfromadam', Authorization: 'Bearer t' });
  expect(f).toHaveBeenCalledWith('https://api.test/doc', { signal: undefined, headers: { 'X-App': 'seventhfromadam', Authorization: 'Bearer t' } });
});

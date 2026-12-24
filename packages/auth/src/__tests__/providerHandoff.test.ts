import { createAuthClient, guardedSession } from '..';
import { linkProvider, signInWithProvider, type ProviderHandoffAdapter } from '../providerHandoff';
import { config, USER } from './fakeApi';

const id = 'H'.repeat(48);
const code = 'C'.repeat(48);
const verifier = 'a'.repeat(64);
const challenge = 'b'.repeat(64);
const browserUrl = `https://app.ethiopiancanon.test/account?provider_handoff=${id}`;

function fixtures(link = false, url = browserUrl) {
  let token = link ? 'signed-in-token' : null;
  const calls: { path: string; body: Record<string, string>; headers: Record<string, string> }[] = [];
  const session = guardedSession({ get: async () => token, set: async (v) => { token = v; }, clear: async () => { token = null; } });
  const fetch = jest.fn(async (address: string, init: { body: string; headers: Record<string, string> }) => {
    const path = new URL(address).pathname;
    calls.push({ path, body: JSON.parse(init.body), headers: init.headers });
    const reply = path.endsWith('/redeem')
      ? link ? { message: 'Provider is now linked to your account.' } : { token: 'new-session', user: USER }
      : { id, url };
    return { ok: true, status: 200, text: async () => JSON.stringify(reply) };
  }) as unknown as typeof globalThis.fetch;
  const client = createAuthClient({ config, session, fetch });
  const adapter: ProviderHandoffAdapter = { providers: ['google', 'apple'], proof: async () => ({ verifier, challenge }), open: jest.fn().mockResolvedValue(code) };
  return { client, calls, adapter };
}

test('Google and Apple share a proof flow and get the existing auth result', async () => {
  for (const provider of ['google', 'apple'] as const) {
    const { client, calls, adapter } = fixtures();
    await expect(signInWithProvider(client, adapter, provider, 'android:device')).resolves.toMatchObject({ kind: 'session', user: USER });
    expect(calls.map(({ body }) => body)).toEqual([
      { provider, code_challenge: challenge },
      { code, code_verifier: verifier, device_name: 'android:device' },
    ]);
    expect(adapter.open).toHaveBeenCalledWith(browserUrl, id);
    expect(calls.every(({ headers }) => !headers.Authorization)).toBe(true);
  }
});

test('closing the browser cancels without a session or a redemption attempt', async () => {
  const { client, calls, adapter } = fixtures();
  adapter.open = async () => null;
  await expect(signInWithProvider(client, adapter, 'apple', 'android:device')).resolves.toBeNull();
  expect(calls).toHaveLength(1);
  await expect(client.session.get()).resolves.toBeNull();
});

test('malformed browser URLs and missing codes are refused before redemption', async () => {
  const invalid = fixtures(false, browserUrl.replace('https:', 'http:'));
  await expect(signInWithProvider(invalid.client, invalid.adapter, 'apple', 'android:device')).rejects.toThrow();
  expect(invalid.adapter.open).not.toHaveBeenCalled();
  const empty = fixtures();
  empty.adapter.open = async () => '';
  await expect(signInWithProvider(empty.client, empty.adapter, 'google', 'android:device')).rejects.toThrow('incomplete');
  expect(empty.calls).toHaveLength(1);
});

test.each(['google', 'apple'] as const)('linking %s sends both requests as the current signed-in account', async provider => {
  const { client, calls, adapter } = fixtures(true);
  await expect(linkProvider(client, adapter, provider)).resolves.toMatchObject({ message: 'Provider is now linked to your account.' });
  expect(calls[0]?.body).toMatchObject({ provider, link: true });
  expect(calls.map(({ headers }) => headers.Authorization)).toEqual(['Bearer signed-in-token', 'Bearer signed-in-token']);
  await expect(client.session.get()).resolves.toBe('signed-in-token');
});

test('account changes while the browser is open prevent linking', async () => {
  const { client, calls, adapter } = fixtures(true);
  adapter.open = async () => { await client.session.set('somebody-else'); return code; };
  await expect(linkProvider(client, adapter, 'apple')).rejects.toThrow('account changed');
  expect(calls).toHaveLength(1);
});

import { ApiError, authErrorMessage, createAuthFlows, DEFAULT_LABELS } from '..';
import { config, EXISTING, fakeApi, makeClient, USER } from './fakeApi';

test('login: posts the credentials with X-App and the host headers, and returns the session', async () => {
  const api = fakeApi(); const { client } = makeClient(api);
  const r = await client.auth.login('jo@example.com', 'Correct-horse1', 'android:abc');
  expect(r).toMatchObject({ kind: 'session', token: 'tok-1', user: USER, trustedDevice: null });
  const call = api.calls[0];
  expect(call.path).toBe('/api/login');
  expect(call.headers['X-App']).toBe('ethiopiancanon');
  expect(call.headers['X-App-Platform']).toBe('android');
  expect(call.headers.Authorization).toBeUndefined();
  expect(call.body).toEqual({ email: 'jo@example.com', password: 'Correct-horse1', device_name: 'android:abc' });
});

test('login: wrong password surfaces the server sentence, not a generic error', async () => {
  const api = fakeApi(); const { client } = makeClient(api);
  const e = await client.auth.login('jo@example.com', 'nope', 'd').catch((x) => x);
  expect(e).toBeInstanceOf(ApiError);
  expect(e.status).toBe(401);
  expect(authErrorMessage(e, DEFAULT_LABELS)).toBe('Invalid credentials');
});

test('register: sends password_confirmation and returns a session for a new email', async () => {
  const api = fakeApi(); const { client } = makeClient(api);
  const r = await createAuthFlows(client).signUp(' New Person ', 'new@example.com', 'Correct-horse1', 'web:1');
  expect(r).toMatchObject({ kind: 'session', user: { id: 8, email: 'new@example.com' } });
  expect(api.calls[0].body).toEqual({ name: 'New Person', email: 'new@example.com', password: 'Correct-horse1', password_confirmation: 'Correct-horse1', device_name: 'web:1' });
});

test('register: an existing email is "welcome back", never "email taken"', async () => {
  const api = fakeApi(); const { client } = makeClient(api);
  const r = await createAuthFlows(client).signUp('Jo', EXISTING, 'Correct-horse1', 'web:1');
  expect(r).toEqual({ kind: 'returning', email: EXISTING, message: DEFAULT_LABELS.returningAccount });
});

test('register: any other validation error is still the server\'s own words', async () => {
  const api = fakeApi(); const { client } = makeClient(api);
  const e = await createAuthFlows(client).signUp('Jo', 'not-an-email', 'Correct-horse1', 'web:1').catch((x) => x);
  expect(e).toBeInstanceOf(ApiError);
  expect(e.message).toBe('The email field must be a valid email address.');
});

test('magic link: send, then the emailed token verifies into a session (round trip)', async () => {
  const api = fakeApi(); const { client } = makeClient(api);
  const flows = createAuthFlows(client);
  expect(await flows.sendMagicLink(' jo@example.com ')).toEqual({ message: 'If that email has an account, a sign-in link is on its way.' });
  expect(api.calls[0]).toMatchObject({ method: 'POST', path: '/api/magic-link', body: { email: 'jo@example.com' } });
  const r = await flows.verifyMagicLink('ml/token 1', 'ios:xyz');
  expect(r).toMatchObject({ kind: 'session', user: USER });
  expect(api.calls[1]).toMatchObject({ method: 'GET', path: '/auth/magic-link/ml%2Ftoken%201?device_name=ios%3Axyz' });
});

test('2FA branch: login answers a challenge; verify signs with the challenge token and remembers the device', async () => {
  const api = fakeApi(); const { client } = makeClient(api, 'tok-existing');
  const first = await client.auth.login('two@example.com', 'Correct-horse1', 'android:abc');
  expect(first).toEqual({ kind: 'challenge', challengeToken: 'chal-1', challenge: { defaultMethod: 'email', methods: [{ key: 'email', label: 'Email me a code' }, { key: 'recovery', label: 'Use a recovery code' }], emailHint: 't***@example.com', emailSent: true } });
  const wrong = await client.twoFactor.verify('chal-1', { method: 'email', code: '000000' }).catch((x) => x);
  expect(wrong.message).toBe('That code is not right.');
  const ok = await client.twoFactor.verify('chal-1', { method: 'email', code: '123456', device_name: 'android:abc' });
  expect(ok).toMatchObject({ kind: 'session', trustedDevice: 'trusted-1', user: { email: 'two@example.com' } });
  const verify = api.calls[api.calls.length - 1];
  expect(verify.headers.Authorization).toBe('Bearer chal-1'); // the challenge, never the stored session
  expect(verify.body).toEqual({ remember_device: true, method: 'email', code: '123456', device_name: 'android:abc' });
});

test('a 401 on an authenticated call tells the listener once, with the token it used', async () => {
  const api = fakeApi(); const { client } = makeClient(api, 'tok-revoked');
  const seen: unknown[] = [];
  client.onUnauthorized((e) => seen.push(e));
  await expect(client.auth.user()).rejects.toMatchObject({ status: 401 });
  expect(seen).toEqual([{ type: 'unauthorized', path: '/api/user', token: 'tok-revoked', generation: 0 }]);
});

test('offline: a transport failure reads as the configured offline sentence', async () => {
  const api = fakeApi({ offline: true }); const { client } = makeClient(api);
  const e = await client.auth.magicLinkSend('jo@example.com').catch((x) => x);
  expect(authErrorMessage(e, { offline: 'No connection (custom).' })).toBe('No connection (custom).');
});

test('a malformed success answer is a SchemaError naming the path, never a silent sign-in', async () => {
  const fetchBad = jest.fn(async () => ({ ok: true, status: 200, text: async () => '{"user":{"id":1}}' })) as unknown as typeof fetch;
  const { client } = makeClient({ ...fakeApi(), fetch: fetchBad });
  await expect(client.auth.login('a@b.c', 'x', 'd')).rejects.toThrow('Unexpected response from /api/login');
});

test('the API base is normalised (config apiBase has a trailing slash)', async () => {
  const api = fakeApi(); const { client } = makeClient(api);
  await client.auth.magicLinkSend('jo@example.com');
  expect((api.fetch as unknown as jest.Mock).mock.calls[0][0]).toBe('https://dev.example.test/api/magic-link');
  expect(config.apiBase.endsWith('/')).toBe(true);
});

test('register: the server\'s stable code (register_refused) is "welcome back" even if the sentence changes', () => {
  const { ApiError: E, isReturningAccount: is } = require('..') as typeof import('..');
  expect(is(new E(422, 'reworded', '/api/register', { message: 'reworded', errors: { email: ['reworded'] }, code: 'register_refused' }))).toBe(true);
  expect(is(new E(422, 'bad email', '/api/register', { message: 'bad email', errors: { email: ['bad email'] } }))).toBe(false);
});

test('Apple: the identity token and first-time name go to /api/auth/apple/token; no config means no call', async () => {
  const { createAuthFlows: flows } = require('..') as typeof import('..');
  const api = fakeApi();
  const { client } = makeClient(api);
  await expect(flows(client).signInWithApple('apple-id-token', 'Ada', 'web:1')).rejects.toThrow('Sign in with Apple is not configured for this app.');
  expect(api.calls).toHaveLength(0);
  const r = await client.auth.appleToken('apple-id-token', 'Ada', 'web:1');
  expect(r.kind).toBe('session');
  expect(api.calls[0]).toMatchObject({ method: 'POST', path: '/api/auth/apple/token', body: { identity_token: 'apple-id-token', name: 'Ada', device_name: 'web:1' } });
});

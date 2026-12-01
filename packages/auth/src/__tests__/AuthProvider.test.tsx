import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AuthProvider, DEFAULT_LABELS, useAuth, useTwoFactorFlow, type AuthResult } from '..';
import { EXISTING, fakeApi, makeClient, USER } from './fakeApi';

function setup(opts: { token?: string | null; api?: ReturnType<typeof fakeApi>; cachedUser?: unknown } = {}) {
  const api = opts.api ?? fakeApi();
  const made = makeClient(api, opts.token ?? null);
  if (opts.cachedUser) made.kv.data.set('user:last', JSON.stringify(opts.cachedUser));
  const identity = jest.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider client={made.client} kv={made.kv} deviceName={async () => 'android:dev1'} onIdentityChange={identity}>{children}</AuthProvider>
  );
  const hook = renderHook(() => useAuth(), { wrapper });
  return { ...made, api, identity, hook, auth: () => hook.result.current };
}

test('boot with no session: signed out, no API call', async () => {
  const t = setup();
  await waitFor(() => expect(t.auth().status).toBe('signed-out'));
  expect(t.api.calls).toHaveLength(0);
});

test('boot with a stored session restores the user', async () => {
  const t = setup({ token: 'tok-existing' });
  await waitFor(() => expect(t.auth().status).toBe('signed-in'));
  expect(t.auth().user).toMatchObject(USER);
});

test('sign in with a password: session stored, user loaded and cached, surface closed', async () => {
  const t = setup();
  await waitFor(() => expect(t.auth().status).toBe('signed-out'));
  act(() => t.auth().openAuth('Sign in to keep your place'));
  let kind: string | undefined;
  await act(async () => { kind = await t.auth().signIn('jo@example.com', 'Correct-horse1'); });
  expect(kind).toBe('session');
  expect(t.auth().status).toBe('signed-in');
  expect(t.token()).toBe('tok-1');
  expect(JSON.parse(t.kv.data.get('user:last')!)).toMatchObject({ email: 'jo@example.com' });
  expect(t.auth().sheet.open).toBe(false);
  expect(t.api.calls.find((c) => c.path === '/api/login')!.body).toMatchObject({ device_name: 'android:dev1' });
});

test('sign up with an existing email: "welcome back" state with the email, no session, no error', async () => {
  const t = setup();
  await waitFor(() => expect(t.auth().status).toBe('signed-out'));
  let kind: string | undefined;
  await act(async () => { kind = await t.auth().signUp('Jo', EXISTING, 'Correct-horse1'); });
  expect(kind).toBe('returning');
  expect(t.auth().returning).toEqual({ email: EXISTING, message: DEFAULT_LABELS.returningAccount });
  expect(t.auth().status).toBe('signed-out');
  expect(t.token()).toBeNull();
});

test('magic link round trip through the provider: send, open the link, signed in', async () => {
  const t = setup();
  await waitFor(() => expect(t.auth().status).toBe('signed-out'));
  await act(async () => { await t.auth().sendMagicLink('jo@example.com'); });
  await act(async () => { await t.auth().verifyMagicLink('ml/token 1'); });
  expect(t.auth().status).toBe('signed-in');
  expect(t.api.calls.map((c) => c.path)).toEqual(['/api/magic-link', '/auth/magic-link/ml%2Ftoken%201?device_name=android%3Adev1', '/api/user']);
});

test('2FA branch end to end: challenge state, the code screen verifies, signed in, device remembered and sent next time', async () => {
  const t = setup();
  await waitFor(() => expect(t.auth().status).toBe('signed-out'));
  let kind: string | undefined;
  await act(async () => { kind = await t.auth().signIn('two@example.com', 'Correct-horse1'); });
  expect(kind).toBe('challenge');
  expect(t.auth().status).toBe('signed-out');
  expect(t.auth().challengeToken).toBe('chal-1');
  const challenge = t.auth().challenge!;
  expect(challenge.defaultMethod).toBe('email');

  const onResult = async (r: AuthResult) => { await t.auth().applyAuthResult(r); };
  const flow = renderHook(() => useTwoFactorFlow({ client: t.client, token: 'chal-1', challenge, deviceName: 'android:dev1', kv: t.kv, onResult }));
  expect(flow.result.current.screen).toBe('email');
  expect(flow.result.current.emailHint).toBe('t***@example.com');
  expect(t.api.calls.some((c) => c.path === '/api/2fa/email/send')).toBe(false); // the server already emailed it
  act(() => flow.result.current.setCode('000000'));
  await act(async () => { await flow.result.current.submit(); });
  expect(flow.result.current.error).toBe('That code is not right.');
  act(() => flow.result.current.setCode('123456'));
  await act(async () => { await flow.result.current.submit(); });
  await waitFor(() => expect(t.auth().status).toBe('signed-in'));
  expect(t.auth().challengeToken).toBeNull();
  expect(t.kv.data.get('tf:trusted-device')).toBe('trusted-1');

  await act(async () => { await t.auth().logout(); });
  await act(async () => { await t.auth().signIn('jo@example.com', 'Correct-horse1'); });
  const lastLogin = t.api.calls.filter((c) => c.path === '/api/login').pop()!;
  expect(lastLogin.headers['X-Trusted-Device']).toBe('trusted-1');
});

test('a session revoked elsewhere signs out quietly with the configured notice', async () => {
  const t = setup({ token: 'tok-existing' });
  await waitFor(() => expect(t.auth().status).toBe('signed-in'));
  t.api.revoke('tok-existing');
  await act(async () => { await t.auth().refreshUser(); });
  expect(t.auth().status).toBe('signed-out');
  expect(t.auth().sheet).toMatchObject({ open: true, message: DEFAULT_LABELS.signedOut });
  expect(t.token()).toBeNull();
  expect(t.identity).toHaveBeenCalledWith(null, USER.id);
});

test('server trouble at boot keeps the session and the last user, marked offline', async () => {
  const t = setup({ token: 'tok-existing', api: fakeApi({ userStatus: 503 }), cachedUser: USER });
  await waitFor(() => expect(t.auth().status).toBe('signed-in'));
  expect(t.auth().offline).toBe(true);
  expect(t.auth().user).toMatchObject(USER);
  expect(t.token()).toBe('tok-existing');
});

test('logout calls the API, clears the session and the cache', async () => {
  const t = setup({ token: 'tok-existing' });
  await waitFor(() => expect(t.auth().status).toBe('signed-in'));
  await act(async () => { await t.auth().logout(); });
  expect(t.auth().status).toBe('signed-out');
  expect(t.token()).toBeNull();
  expect(t.kv.data.has('user:last')).toBe(false);
  expect(t.api.calls.some((c) => c.path === '/api/logout')).toBe(true);
  expect(t.auth().sheet.open).toBe(false); // a sign-out the person asked for shows no notice
});

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { SETUP_TOTP_FLAG, useTwoFactorFlow, type Challenge } from '..';
import { fakeApi, makeClient } from './fakeApi';

const totp: Challenge = { defaultMethod: 'totp', emailHint: 'j***@example.com', emailSent: false, methods: [{ key: 'totp', label: 'Use my authenticator app' }, { key: 'email', label: 'Email me a code' }, { key: 'recovery', label: 'Use a recovery code' }] };
const email: Challenge = { defaultMethod: 'email', emailHint: null, emailSent: false, methods: [{ key: 'email', label: 'Email me a code' }] };

function flow(challenge: Challenge) {
  const api = fakeApi(); const { client, kv } = makeClient(api);
  const onResult = jest.fn(async () => {});
  const h = renderHook(() => useTwoFactorFlow({ client, token: 'chal-1', challenge, deviceName: 'web:1', kv, onResult }));
  return { api, kv, onResult, h, f: () => h.result.current };
}

test('opens on the authenticator default; Try another way lists exactly the API methods; choosing email sends a code', async () => {
  const t = flow(totp);
  expect(t.f().screen).toBe('totp');
  expect(t.f().canTryAnotherWay).toBe(true);
  act(() => t.f().tryAnotherWay());
  expect(t.f().screen).toBe('other');
  expect(t.f().methods.map((m) => m.key)).toEqual(['totp', 'email', 'recovery']);
  await act(async () => { await t.f().choose('email'); });
  expect(t.f().screen).toBe('email');
  expect(t.f().info).toBe('sent');
  expect(t.api.calls.filter((c) => c.path === '/api/2fa/email/send')).toHaveLength(1);
  expect(t.api.calls[0].headers.Authorization).toBe('Bearer chal-1');
});

test('an email default the server did not send is sent on open, once', async () => {
  const t = flow(email);
  await waitFor(() => expect(t.api.calls.filter((c) => c.path === '/api/2fa/email/send')).toHaveLength(1));
  t.h.rerender({});
  expect(t.api.calls.filter((c) => c.path === '/api/2fa/email/send')).toHaveLength(1);
  expect(t.f().canTryAnotherWay).toBe(false);
});

test('code length gates submit: 6 for codes, 8 for recovery', () => {
  const t = flow(totp);
  act(() => t.f().setCode('12345'));
  expect(t.f().canSubmit).toBe(false);
  act(() => t.f().setCode('123456'));
  expect(t.f().canSubmit).toBe(true);
  act(() => { t.f().tryAnotherWay(); });
  act(() => { void t.f().choose('recovery'); });
  act(() => t.f().setCode('ABCDEF1'));
  expect(t.f().canSubmit).toBe(false);
  act(() => t.f().setCode('ABCDEF12'));
  expect(t.f().canSubmit).toBe(true);
});

test('"prefer an authenticator app" leaves the setup flag; Back clears it', async () => {
  const t = flow({ ...email, emailSent: true });
  act(() => t.f().preferApp());
  expect(t.f().screen).toBe('prefer-app');
  await waitFor(() => expect(t.kv.data.get(SETUP_TOTP_FLAG)).toBe('1'));
  await act(async () => { await t.f().back(); });
  expect(t.kv.data.has(SETUP_TOTP_FLAG)).toBe(false);
});

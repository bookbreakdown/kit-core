import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { AuthProvider, AuthUiProvider, DEFAULT_LABELS, MagicLinkLanding, ManageAccount, PasswordSetupScreen, SignInFlow, useAuth, type AuthConfig, type AppleNativeAdapter, type GoogleNativeAdapter } from '..';
import type { Theme } from '@libraryofages/kit-core';
import { config as baseConfig, EXISTING, fakeApi, makeClient } from './fakeApi';
import { createAuthClient, createTrustedDevice, guardedSession } from '..';

const THEME: Theme = { name: 'test', colors: { background: 'rgb(1, 1, 1)', text: 'rgb(2, 2, 2)', muted: 'rgb(3, 3, 3)', accent: 'rgb(4, 4, 4)', surface: 'rgb(5, 5, 5)', border: 'rgb(6, 6, 6)' }, fonts: { serif: 'Serif', sans: 'Sans' } };

let probe: ReturnType<typeof useAuth> | null = null;
const messagesSeen: string[] = [];
function Probe() { probe = useAuth(); if (probe.sheet.message) messagesSeen.push(probe.sheet.message); return null; }

function mount(ui: ReactNode, opts: { api?: ReturnType<typeof fakeApi>; token?: string | null; config?: Partial<AuthConfig>; google?: GoogleNativeAdapter; apple?: AppleNativeAdapter; platform?: string; renderQr?: (qr: { otpauthUrl: string } | { svg: string }) => ReactNode } = {}) {
  const api = opts.api ?? fakeApi();
  const made = makeClient(api, opts.token ?? null);
  const client = opts.config
    ? createAuthClient({ config: { ...baseConfig, ...opts.config }, session: made.session, trustedDevice: createTrustedDevice(made.kv), fetch: api.fetch })
    : made.client;
  const r = render(
    <AuthProvider client={client} kv={made.kv} deviceName={async () => 'android:dev1'}>
      <AuthUiProvider client={client} theme={THEME} platform={opts.platform ?? 'android'} googleNative={opts.google} appleNative={opts.apple} renderQr={opts.renderQr}>
        <Probe />{ui}
      </AuthUiProvider>
    </AuthProvider>,
  );
  return { ...r, ...made, api, kv: made.kv };
}

const signedOut = () => waitFor(() => expect(probe?.status).toBe('signed-out'));

test('start: email always; Google and Apple only when configured AND runnable here', async () => {
  mount(<SignInFlow kv={{ get: async () => null, set: async () => {}, del: async () => {} }} />);
  await signedOut();
  expect(screen.getByTestId('auth-continue-email')).toBeTruthy();
  expect(screen.queryByTestId('auth-google')).toBeNull();
  expect(screen.queryByTestId('auth-apple')).toBeNull();
  expect(screen.getByTestId('auth-intro')).toHaveTextContent('Sign in with your test account to use Test Vertical on every device.');
});

test('branded start takes the email on the first screen and preserves it on Continue and Back', async () => {
  mount(<SignInFlow brandHeading="Learn Thomas Aquinas" kv={{ get: async () => null, set: async () => {}, del: async () => {} }} />);
  await signedOut();
  expect(screen.getByText('Brought to you by Clear Text Editions')).toBeTruthy();
  const firstEmail = screen.getByTestId('auth-start-email');
  fireEvent.press(screen.getByTestId('auth-continue-email'));
  expect(screen.getByTestId('auth-step-start')).toBeTruthy();
  fireEvent.changeText(firstEmail, 'jo@example.com');
  fireEvent.press(screen.getByTestId('auth-continue-email'));
  expect(screen.getByTestId('auth-email')).toHaveProp('value', 'jo@example.com');
  fireEvent.press(screen.getByTestId('auth-back'));
  expect(screen.getByTestId('auth-start-email')).toHaveProp('value', 'jo@example.com');
});

test('a configured provider with no native adapter on this platform shows no button (never a broken one)', async () => {
  mount(<SignInFlow kv={{ get: async () => null, set: async () => {}, del: async () => {} }} />, { config: { providers: { ...baseConfig.providers, google: { webClientId: 'w', iosClientId: null }, apple: { serviceId: 's' } } } });
  await signedOut();
  expect(screen.queryByTestId('auth-google')).toBeNull();
  expect(screen.queryByTestId('auth-apple')).toBeNull();
});

test('Google and Apple native: the host adapter token is exchanged and signs in (Apple sends the first-time name)', async () => {
  const google = { signIn: jest.fn(async () => 'google-id-token') };
  const apple = { available: true, signIn: jest.fn(async () => ({ identityToken: 'apple-id-token', name: 'Ada Reader' })) };
  const t = mount(<SignInFlow kv={{ get: async () => null, set: async () => {}, del: async () => {} }} />, { google, apple, config: { providers: { ...baseConfig.providers, google: { webClientId: 'w', iosClientId: null }, apple: { serviceId: 's' } } } });
  await signedOut();
  fireEvent.press(screen.getByTestId('auth-apple'));
  await waitFor(() => expect(probe?.status).toBe('signed-in'));
  expect(t.api.calls.find((c) => c.path === '/api/auth/apple/token')!.body).toEqual({ identity_token: 'apple-id-token', name: 'Ada Reader', device_name: 'android:dev1' });
  await act(async () => { await probe!.logout(); });
  fireEvent.press(screen.getByTestId('auth-google'));
  await waitFor(() => expect(probe?.status).toBe('signed-in'));
  expect(t.api.calls.some((c) => c.path === '/api/auth/google/token')).toBe(true);
});

test('email → magic link: send, then the sent sentence names the address', async () => {
  const t = mount(<SignInFlow kv={{ get: async () => null, set: async () => {}, del: async () => {} }} />);
  await signedOut();
  fireEvent.press(screen.getByTestId('auth-continue-email'));
  fireEvent.changeText(screen.getByTestId('auth-email'), 'jo@example.com');
  fireEvent.press(screen.getByTestId('auth-magic-link'));
  await waitFor(() => expect(screen.getByTestId('auth-sent')).toHaveTextContent('We emailed a sign-in link to jo@example.com. Open it on this device.'));
  expect(t.api.calls.find((c) => c.path === '/api/magic-link')!.body).toEqual({ email: 'jo@example.com' });
});

test('password sign-in: a wrong password shows the server sentence; the right one signs in and calls onSignedIn', async () => {
  const onSignedIn = jest.fn();
  mount(<SignInFlow kv={{ get: async () => null, set: async () => {}, del: async () => {} }} onSignedIn={onSignedIn} />);
  await signedOut();
  fireEvent.press(screen.getByTestId('auth-continue-email'));
  fireEvent.changeText(screen.getByTestId('auth-email'), 'jo@example.com');
  fireEvent.press(screen.getByTestId('auth-use-password'));
  fireEvent.changeText(screen.getByTestId('auth-password'), 'nope');
  fireEvent.press(screen.getByTestId('auth-submit'));
  await waitFor(() => expect(screen.getByTestId('auth-error')).toHaveTextContent('Invalid credentials'));
  fireEvent.changeText(screen.getByTestId('auth-password'), 'Correct-horse1');
  fireEvent.press(screen.getByTestId('auth-submit'));
  await waitFor(() => expect(probe?.status).toBe('signed-in'));
  expect(onSignedIn).toHaveBeenCalledTimes(1);
});

test('sign-up on an existing email lands on "welcome back" with the email kept and sign-in offered, not "email taken"', async () => {
  mount(<SignInFlow kv={{ get: async () => null, set: async () => {}, del: async () => {} }} initialMode="signup" />);
  await signedOut();
  fireEvent.press(screen.getByTestId('auth-continue-email'));
  fireEvent.changeText(screen.getByTestId('auth-email'), EXISTING);
  fireEvent.press(screen.getByTestId('auth-use-password'));
  fireEvent.changeText(screen.getByTestId('auth-name'), 'Jo');
  fireEvent.changeText(screen.getByTestId('auth-password'), 'Correct-horse1');
  fireEvent.press(screen.getByTestId('auth-submit'));
  await waitFor(() => expect(screen.getByTestId('auth-step-returning')).toBeTruthy());
  expect(screen.getByTestId('auth-title')).toHaveTextContent('Welcome back');
  expect(screen.getByTestId('auth-email-shown')).toHaveTextContent(EXISTING);
  expect(screen.getByTestId('auth-submit')).toHaveTextContent('Sign in');
  expect(screen.queryByTestId('auth-error')).toBeNull();
});

test('2FA: the challenge opens the code screen on the default method; a wrong code is the server sentence; the right one signs in', async () => {
  const t = mount(<SignInFlow kv={{ get: async () => null, set: async () => {}, del: async () => {} }} />);
  await signedOut();
  fireEvent.press(screen.getByTestId('auth-continue-email'));
  fireEvent.changeText(screen.getByTestId('auth-email'), 'two@example.com');
  fireEvent.press(screen.getByTestId('auth-use-password'));
  fireEvent.changeText(screen.getByTestId('auth-password'), 'Correct-horse1');
  fireEvent.press(screen.getByTestId('auth-submit'));
  await waitFor(() => expect(screen.getByTestId('tf-email')).toBeTruthy());
  expect(screen.getByTestId('tf-heading')).toHaveTextContent('We sent a code to t***@example.com');
  fireEvent.changeText(screen.getByTestId('tf-code'), '000000');
  fireEvent.press(screen.getByTestId('tf-continue'));
  await waitFor(() => expect(screen.getByTestId('tf-error')).toHaveTextContent('That code is not right.'));
  fireEvent.press(screen.getByTestId('tf-other-link'));
  expect(screen.getByTestId('tf-method-recovery')).toHaveTextContent('Use a recovery code');
  fireEvent.press(screen.getByTestId('tf-back'));
  fireEvent.changeText(screen.getByTestId('tf-code'), '123456');
  fireEvent.press(screen.getByTestId('tf-continue'));
  await waitFor(() => expect(probe?.status).toBe('signed-in'));
  expect(probe?.challengeToken).toBeNull();
  expect(t.api.calls.find((c) => c.path === '/api/2fa/verify' && (c.body as { code: string }).code === '123456')!.body).toMatchObject({ method: 'email', remember_device: true });
});

test('magic-link landing verifies the token once and reports the session', async () => {
  const onDone = jest.fn();
  const t = mount(<MagicLinkLanding token="ml/token 1" onDone={onDone} />);
  await waitFor(() => expect(onDone).toHaveBeenCalledWith('session'));
  expect(probe?.status).toBe('signed-in');
  expect(t.api.calls.filter((c) => c.path.startsWith('/auth/magic-link/'))).toHaveLength(1);
  expect(screen.getByTestId('magic-link-status')).toHaveTextContent('Signed in');
});

test('manage account: identity, methods, extra security from the server summary, purchases as sent', async () => {
  mount(<ManageAccount />, { api: fakeApi({ richUser: true }), token: 'tok-existing' });
  await waitFor(() => expect(screen.getByTestId('account-home')).toBeTruthy());
  expect(screen.getByTestId('account-email')).toHaveTextContent('jo@example.com');
  expect(screen.getByTestId('account-security')).toHaveTextContent('Extra securityOn, by email code');
  expect(screen.getByTestId('account-owned-catalogue:ethiopiancanon')).toHaveTextContent('Ethiopian Bible unlock');
  fireEvent.press(screen.getByTestId('account-password'));
  await waitFor(() => expect(screen.getByTestId('account-info')).toHaveTextContent('We emailed you a link to set your password.'));
  fireEvent.press(screen.getByTestId('account-security'));
  expect(screen.getByTestId('security-required-note')).toBeTruthy();
  expect(screen.queryByTestId('security-turn-off')).toBeNull(); // required by a purchase: the server's answer
});

test('delete account: a 403 asks to sign in again; with the password it is deleted and signed out', async () => {
  mount(<ManageAccount />, { api: fakeApi({ richUser: true }), token: 'tok-existing' });
  await waitFor(() => expect(screen.getByTestId('account-home')).toBeTruthy());
  fireEvent.press(screen.getByTestId('account-delete-link'));
  fireEvent.changeText(screen.getByTestId('delete-password'), 'wrong');
  fireEvent.press(screen.getByTestId('delete-submit'));
  await waitFor(() => expect(screen.getByTestId('delete-reauth')).toBeTruthy());
  fireEvent.changeText(screen.getByTestId('delete-password'), 'Correct-horse1');
  fireEvent.press(screen.getByTestId('delete-submit'));
  await waitFor(() => expect(screen.getByTestId('account-deleted')).toBeTruthy());
  expect(probe?.status).toBe('signed-out');
  // The token was revoked by the deletion, so logout's own call is a 401: the surface says "deleted", not "signed out because…".
  await waitFor(() => expect(probe?.sheet.message).toMatch(/^Your account is disabled\. It will be erased on /));
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  expect(probe?.sheet.message).toMatch(/^Your account is disabled\./);
  expect(messagesSeen.filter((m) => m === DEFAULT_LABELS.signedOut)).toEqual([]);
});

test('theme tokens come from the host: the primary button fills with accent, text uses the host fonts', async () => {
  mount(<SignInFlow kv={{ get: async () => null, set: async () => {}, del: async () => {} }} />);
  await signedOut();
  const btn = screen.getByTestId('auth-continue-email');
  expect(StyleSheet.flatten(btn.props.style)).toMatchObject({ backgroundColor: 'rgb(4, 4, 4)' });
  expect(StyleSheet.flatten(screen.getByTestId('auth-title').props.style)).toMatchObject({ color: 'rgb(2, 2, 2)', fontFamily: 'Serif' });
});

test('password set-up: a new account scans the QR the host draws, confirms a code, and is signed in', async () => {
  const onDone = jest.fn();
  const renderQr = jest.fn(() => null);
  const t = mount(<PasswordSetupScreen email="jo@example.com" token="setup-tok" onDone={onDone} />, { renderQr });
  await waitFor(() => expect(screen.getByTestId('setup-enrol')).toBeTruthy());
  expect(renderQr).toHaveBeenCalledWith({ otpauthUrl: 'otpauth://totp/CTE:jo@example.com?secret=JBSWY3DPEHPK3PXP' });
  expect(screen.getByTestId('setup-secret')).toHaveTextContent('Key: JBSWY3DPEHPK3PXP');
  fireEvent.changeText(screen.getByTestId('setup-password'), 'Str0ng!Passphrase');
  fireEvent.changeText(screen.getByTestId('setup-code'), '000000');
  fireEvent.press(screen.getByTestId('setup-submit'));
  await waitFor(() => expect(screen.getByTestId('setup-error')).toHaveTextContent('That code is not right.'));
  fireEvent.changeText(screen.getByTestId('setup-code'), '123456');
  fireEvent.press(screen.getByTestId('setup-submit'));
  await waitFor(() => expect(onDone).toHaveBeenCalledWith('session'));
  expect(t.api.calls.find((c) => c.path === '/api/password-setup/complete' && (c.body as { totp_code: string }).totp_code === '123456')!.body)
    .toMatchObject({ email: 'jo@example.com', token: 'setup-tok', password: 'Str0ng!Passphrase', password_confirmation: 'Str0ng!Passphrase', totp_secret: 'JBSWY3DPEHPK3PXP' });
});

test('password set-up: an expired link shows the server sentence and no form', async () => {
  mount(<PasswordSetupScreen email="jo@example.com" token="old" onDone={jest.fn()} />);
  await waitFor(() => expect(screen.getByTestId('setup-error')).toHaveTextContent('This link has expired. Ask for a new one.'));
  expect(screen.queryByTestId('setup-submit')).toBeNull();
});

test('Android gains provider actions when configuration arrives after the email form mounts', async () => {
  const { client, kv } = makeClient(fakeApi(), null);
  const ui = (enabled: boolean) => (
    <AuthProvider client={client} kv={kv} deviceName={async () => 'android:dev1'}>
      <AuthUiProvider client={client} theme={THEME} platform="android" providerHandoff={enabled ? {
        providers: ['google', 'apple'], open: jest.fn(), proof: jest.fn(),
      } : undefined}>
        <Probe /><SignInFlow kv={kv} brandHeading="The Ethiopian Bible" />
      </AuthUiProvider>
    </AuthProvider>
  );
  const view = render(ui(false));
  await signedOut();
  expect(screen.queryByTestId('auth-google')).toBeNull();
  fireEvent.changeText(screen.getByTestId('auth-start-email'), 'jo@example.com');
  view.rerender(ui(true));
  expect(screen.getByTestId('auth-google')).toBeTruthy();
  expect(screen.getByTestId('auth-apple')).toBeTruthy();
  expect(screen.getByTestId('auth-start-email')).toHaveProp('value', 'jo@example.com');
  view.rerender(ui(false));
  expect(screen.queryByTestId('auth-apple')).toBeNull();
});

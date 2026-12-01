import { AuthConfigError, createAuthFlows, enabledProviders, validateAuthConfig } from '..';
import { config, fakeApi, makeClient } from './fakeApi';

test('a complete config validates and resolves labels', () => {
  const c = validateAuthConfig(config);
  expect(c.apiBase).toBe('https://dev.example.test');
  expect(c.labels.returningAccount).toMatch(/already has an account/);
});

test.each([
  ['no apiBase', { ...config, apiBase: '' }],
  ['bad app key', { ...config, app: 'Ethiopian Canon' }],
  ['no brand', { ...config, brand: { name: '', accountName: 'x' } }],
  ['providers missing google', { ...config, providers: { password: true, magicLink: true, apple: null } }],
  ['no way in', { ...config, providers: { password: false, magicLink: false, google: null, apple: null } }],
  ['no twoFactor', { ...config, twoFactor: undefined }],
])('fails fast: %s', (_name, bad) => {
  expect(() => validateAuthConfig(bad as never)).toThrow(AuthConfigError);
});

test('a provider shows only when its config is complete: null or empty ids mean no button', () => {
  expect(enabledProviders({ password: true, magicLink: true, google: null, apple: null })).toEqual({ password: true, magicLink: true, google: false, googleIos: false, apple: false });
  expect(enabledProviders({ password: false, magicLink: true, google: { webClientId: '', iosClientId: null }, apple: { serviceId: ' ' } })).toMatchObject({ google: false, apple: false });
  expect(enabledProviders({ password: false, magicLink: true, google: { webClientId: 'w.apps.googleusercontent.com', iosClientId: null }, apple: { serviceId: 'com.cte.signin' } })).toMatchObject({ google: true, googleIos: false, apple: true });
});

test('labels come from config: the package holds no brand copy', () => {
  const c = validateAuthConfig({ ...config, labels: { returningAccount: 'Welcome back to Test Vertical.' } });
  expect(c.labels.returningAccount).toBe('Welcome back to Test Vertical.');
});

test('Google with no config is refused before any network call', async () => {
  const api = fakeApi(); const { client } = makeClient(api);
  await expect(createAuthFlows(client).signInWithGoogle('id-token', 'web:1')).rejects.toThrow('not configured');
  expect(api.calls).toHaveLength(0);
});

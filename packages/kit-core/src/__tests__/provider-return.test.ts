import { providerBrowserUrl, providerProof, providerReturnUrl, readProviderReturn } from '../provider-return';

const state = 's'.repeat(48);
const code = 'A'.repeat(48);
const callback = providerReturnUrl('test-app');

test('a provider browser URL must use HTTPS, the expected path and the requested state', () => {
  const url = `https://example.test/account?provider_handoff=${state}`;
  expect(providerBrowserUrl(url, state, '/account')).toBe(url);
  expect(() => providerBrowserUrl(url, state, '/auth/apple')).toThrow();
  expect(() => providerBrowserUrl(url, 'bad', '/account')).toThrow();
  expect(() => providerBrowserUrl(url.replace('https:', 'http:'), state, '/account')).toThrow();
});

test('only the exact app callback returns the code for its open request', () => {
  const suffix = `?state=${state}&code=${code}`;
  expect(readProviderReturn(callback + suffix, callback, state)).toBe(code);
  expect(readProviderReturn(`${callback}?state=${state}&cancelled=1`, callback, state)).toBeNull();
  expect(() => readProviderReturn(`${callback}?state=${state}&failed=1`, callback, state)).toThrow('verified');
  expect(() => readProviderReturn(callback + suffix, callback, 'somebody-else')).toThrow();
  expect(() => readProviderReturn(callback + '.example' + suffix, callback, state)).toThrow();
  expect(() => readProviderReturn(callback + '/route' + suffix, callback, state)).toThrow();
  expect(() => readProviderReturn(callback.replace('test-app', 'other-app') + suffix, callback, state)).toThrow();
  expect(() => readProviderReturn(`${callback}?state=${state}`, callback, state)).toThrow('incomplete');
});

test('provider proof hashes 32 bytes of host cryptographic randomness', async () => {
  const random = jest.fn(async () => new Uint8Array(32).fill(17));
  const hash = jest.fn(async () => 'derived-hash');
  await expect(providerProof(random, hash)).resolves.toEqual({ verifier: '11'.repeat(32), challenge: 'derived-hash' });
  expect(random).toHaveBeenCalledWith(32);
  expect(hash).toHaveBeenCalledWith('11'.repeat(32));
});

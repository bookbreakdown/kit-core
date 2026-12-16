import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytesAsync } from 'expo-crypto';
import { openAuthSessionAsync } from 'expo-web-browser';
import type { ExternalProvider, ProviderHandoffAdapter } from '@libraryofages/auth';

export function nativeProviderHandoff(scheme: string, providers: readonly ExternalProvider[]): ProviderHandoffAdapter {
  const callback = `${scheme}://provider-sign-in`;
  return {
    providers,
    async proof() {
      const bytes = await getRandomBytesAsync(32);
      const verifier = Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
      return { verifier, challenge: await digestStringAsync(CryptoDigestAlgorithm.SHA256, verifier) };
    },
    async open(url, id) {
      const result = await openAuthSessionAsync(url, callback);
      if (result.type !== 'success') return null;
      const returned = new URL(result.url);
      const expected = new URL(callback);
      if (returned.protocol !== expected.protocol || returned.host !== expected.host || returned.pathname !== expected.pathname
          || returned.username || returned.password || returned.hash || returned.searchParams.get('state') !== id) {
        throw new Error('The browser could not return to sign-in. Please try again.');
      }
      if (returned.searchParams.get('cancelled') === '1') return null;
      const code = returned.searchParams.get('code');
      if (!code) throw new Error('The browser sign-in was incomplete. Please try again.');
      return code;
    },
  };
}

export const isProviderReturn = (url: string) => /^[a-z0-9+.-]+:\/\/provider-sign-in(?:[?#]|$)/i.test(url);

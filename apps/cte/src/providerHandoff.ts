import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytesAsync } from 'expo-crypto';
import { openAuthSessionAsync } from 'expo-web-browser';
import type { ExternalProvider, ProviderHandoffAdapter } from '@libraryofages/auth';
import { providerProof, providerReturnUrl, readProviderReturn } from '@libraryofages/kit-core';

export function nativeProviderHandoff(scheme: string, providers: readonly ExternalProvider[]): ProviderHandoffAdapter {
  const callback = providerReturnUrl(scheme);
  return {
    providers,
    proof: () => providerProof(getRandomBytesAsync, (value) => digestStringAsync(CryptoDigestAlgorithm.SHA256, value)),
    async open(url, id) {
      const result = await openAuthSessionAsync(url, callback);
      return result.type === 'success' ? readProviderReturn(result.url, callback, id) : null;
    },
  };
}

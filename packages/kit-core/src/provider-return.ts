/** Secure provider handoff primitives shared by the native hosts. */
export async function providerProof(
  randomBytes: (length: number) => Promise<Uint8Array>,
  sha256: (text: string) => Promise<string>,
) {
  const bytes = await randomBytes(32);
  const verifier = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { verifier, challenge: await sha256(verifier) };
}

export function providerBrowserUrl(url: string, id: string, path: '/account' | '/auth/apple'): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== path
      || parsed.searchParams.get('provider_handoff') !== id) {
    throw new Error('The sign-in address could not be verified. Please try again.');
  }
  return parsed.href;
}

export function providerReturnUrl(scheme: string): string {
  return `${scheme}://provider-sign-in`;
}

export function readProviderReturn(url: string, callback: string, id: string): string | null {
  const returned = new URL(url);
  const expected = new URL(callback);
  if (returned.protocol !== expected.protocol || returned.host !== expected.host || returned.pathname !== expected.pathname
      || returned.username || returned.password || returned.hash || returned.searchParams.get('state') !== id) {
    throw new Error('The browser could not return to sign-in. Please try again.');
  }
  if (returned.searchParams.get('cancelled') === '1') return null;
  if (returned.searchParams.get('failed') === '1') throw new Error('Sign-in could not be verified. Please try again.');
  const code = returned.searchParams.get('code');
  if (!code || !/^[a-z0-9]{48}$/i.test(code)) throw new Error('The browser sign-in was incomplete. Please try again.');
  return code;
}

export const isProviderReturn = (url: string) => /^[a-z0-9+.-]+:\/\/provider-sign-in(?:[?#]|$)/i.test(url);

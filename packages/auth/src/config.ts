import type { AuthConfig, AuthLabels, AuthProviders } from './types';

export const DEFAULT_LABELS: AuthLabels = {
  offline: 'You are offline. Signing in needs a connection; reading and listening work without an account.',
  signedOut: 'You were signed out because your password or security settings changed. Please sign in again.',
  accountChanged: 'Your account changed while signing in.',
  signInToContinue: 'Sign in to continue.',
  returningAccount: 'Welcome back. This email already has an account: sign in, or email yourself a sign-in link.',
};

export class AuthConfigError extends Error {
  constructor(message: string) { super(message); this.name = 'AuthConfigError'; }
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Fail fast on a config that would render a broken sign-in: a missing API base, app key or brand,
 * or no way in at all. Returns the config with labels resolved. Throws `AuthConfigError`.
 */
export function validateAuthConfig(config: AuthConfig): AuthConfig & { labels: AuthLabels } {
  const c = config as Partial<AuthConfig> | null | undefined;
  if (!c || typeof c !== 'object') throw new AuthConfigError('Auth config is missing.');
  if (!isText(c.apiBase) || !/^https?:\/\//.test(c.apiBase)) throw new AuthConfigError('Auth config needs apiBase (an http(s) origin).');
  if (!isText(c.app) || !/^[a-z0-9_]+$/.test(c.app)) throw new AuthConfigError('Auth config needs app: the lowercase vertical key sent as X-App.');
  if (!c.brand || !isText(c.brand.name) || !isText(c.brand.accountName)) throw new AuthConfigError('Auth config needs brand.name and brand.accountName.');
  const p = c.providers;
  if (!p || typeof p.password !== 'boolean' || typeof p.magicLink !== 'boolean' || p.google === undefined || p.apple === undefined) {
    throw new AuthConfigError('Auth config needs providers { password, magicLink, google|null, apple|null }.');
  }
  if (!c.twoFactor || typeof c.twoFactor.rememberDevice !== 'boolean') throw new AuthConfigError('Auth config needs twoFactor.rememberDevice.');
  const on = enabledProviders(p);
  if (!on.password && !on.magicLink && !on.google && !on.apple) throw new AuthConfigError('Auth config enables no way to sign in.');
  return { ...(c as AuthConfig), apiBase: c.apiBase.replace(/\/+$/, ''), labels: { ...DEFAULT_LABELS, ...(c.labels ?? {}) } };
}

/** The providers a screen may show. A provider shows only when its config is complete. */
export function enabledProviders(p: AuthProviders): { password: boolean; magicLink: boolean; google: boolean; googleIos: boolean; apple: boolean } {
  return {
    password: p.password === true,
    magicLink: p.magicLink === true,
    google: !!p.google && isText(p.google.webClientId),
    googleIos: !!p.google && isText(p.google.webClientId) && isText(p.google.iosClientId),
    apple: !!p.apple && isText(p.apple.serviceId),
  };
}

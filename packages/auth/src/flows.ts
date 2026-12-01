import type { AuthClient, BonusAuthInput } from './client';
import { isReturningAccount } from './errors';
import type { AuthOutcome, AuthResult } from './types';

/**
 * The sign-in journeys as plain async functions over the client. Each returns what happened;
 * the provider applies it. No screen logic and no copy except the configured labels.
 */
export function createAuthFlows(client: AuthClient) {
  const { auth, labels, config } = client;
  return {
    signIn: (email: string, password: string, deviceName: string, bonus?: BonusAuthInput): Promise<AuthResult> => auth.login(email.trim(), password, deviceName, bonus),
    /** A sign-up that meets an existing account is a returning person: "welcome back", never "email taken". */
    async signUp(name: string, email: string, password: string, deviceName: string, bonus?: BonusAuthInput): Promise<AuthOutcome> {
      try { return await auth.register(name.trim(), email.trim(), password, deviceName, bonus); }
      catch (e) { if (isReturningAccount(e)) return { kind: 'returning', email: email.trim(), message: labels.returningAccount }; throw e; }
    },
    sendMagicLink: (email: string) => auth.magicLinkSend(email.trim()),
    verifyMagicLink: (token: string, deviceName: string): Promise<AuthResult> => auth.magicLinkVerify(token, deviceName),
    /** Exchange a Google ID token. Refused before any network call when this app has no Google config. */
    async signInWithGoogle(idToken: string, deviceName: string): Promise<AuthResult> {
      if (!config.providers.google || !config.providers.google.webClientId) throw new Error('Google sign-in is not configured for this app.');
      return auth.googleToken(idToken, deviceName);
    },
    /** Exchange an Apple identity token. Refused before any network call when this app has no Apple config. */
    async signInWithApple(identityToken: string, name: string | null | undefined, deviceName: string): Promise<AuthResult> {
      if (!config.providers.apple || !config.providers.apple.serviceId) throw new Error('Sign in with Apple is not configured for this app.');
      return auth.appleToken(identityToken, name, deviceName);
    },
    restore: (restoreToken: string, deviceName: string): Promise<AuthResult> => auth.restore(restoreToken, deviceName),
  };
}

export type AuthFlows = ReturnType<typeof createAuthFlows>;

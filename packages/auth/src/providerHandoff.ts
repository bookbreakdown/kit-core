import type { AuthClient } from './client';
import { SchemaError } from './errors';
import { parseAuthResult, parseLoose, parseMessage } from './parse';

export type ExternalProvider = 'google' | 'apple';

export interface ProviderHandoffAdapter {
  providers: readonly ExternalProvider[];
  proof(): Promise<{ verifier: string; challenge: string }>;
  open(url: string, id: string): Promise<string | null>;
}

const base = '/api/auth/provider-handoff';
const isProof = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isId = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9]{48}$/i.test(value);

async function complete(client: AuthClient, adapter: ProviderHandoffAdapter, provider: ExternalProvider, link: boolean) {
  const { verifier, challenge } = await adapter.proof();
  if (!isProof(verifier) || !isProof(challenge)) throw new Error('Could not start a secure sign-in. Please try again.');
  const start = await client.request(base, {
    method: 'POST', auth: link ? 'required' : 'none',
    body: { provider, code_challenge: challenge, ...(link ? { link: true } : {}) }, parse: parseLoose,
  });
  if (!isId(start.id) || typeof start.url !== 'string') throw new SchemaError(base, 'invalid request');
  const url = new URL(start.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/account'
      || url.searchParams.get('provider_handoff') !== start.id) throw new SchemaError(base, 'invalid browser address');
  const code = await adapter.open(url.href, start.id);
  if (code === null) return null;
  if (!isId(code)) throw new Error('The browser sign-in was incomplete. Please try again.');

  return { id: start.id, verifier, code };
}

export async function signInWithProvider(client: AuthClient, adapter: ProviderHandoffAdapter, provider: ExternalProvider, deviceName: string) {
  const proof = await complete(client, adapter, provider, false);
  return proof && client.request(`${base}/${proof.id}/redeem`, {
    method: 'POST', auth: 'none', body: { code_verifier: proof.verifier, code: proof.code, device_name: deviceName }, parse: parseAuthResult,
  });
}

export async function linkApple(client: AuthClient, adapter: ProviderHandoffAdapter) {
  const generation = client.session.generation();
  const proof = await complete(client, adapter, 'apple', true);
  if (client.session.generation() !== generation) throw new Error(client.labels.accountChanged);
  return proof && client.request(`${base}/${proof.id}/redeem`, {
    method: 'POST', auth: 'required', body: { code_verifier: proof.verifier, code: proof.code }, parse: parseMessage,
  });
}

export function providerHandoffDetails(client: AuthClient, id: string) {
  if (!isId(id)) return Promise.reject(new Error('This sign-in request is invalid. Start again in the app.'));
  return client.request(`${base}/${id}/details`, {
    method: 'POST', auth: 'none', body: {},
    parse: (json, path) => {
      const data = parseLoose(json, path);
      if ((data.provider !== 'google' && data.provider !== 'apple') || !isProof(data.nonce)) {
        throw new SchemaError(path, 'invalid provider request');
      }
      return { provider: data.provider, nonce: data.nonce };
    },
  });
}

export async function authorizeProviderHandoff(client: AuthClient, id: string, token: string, name?: string | null) {
  if (!isId(id)) throw new Error('This sign-in request is invalid. Start again in the app.');
  return client.request(`${base}/${id}/authorize`, {
    method: 'POST', auth: 'none', body: { token, name },
    parse: (json, path) => {
      const { code } = parseLoose(json, path);
      if (!isId(code)) throw new SchemaError(path, 'invalid authorization code');
      return code;
    },
  });
}

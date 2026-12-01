import type { AuthLabels } from './types';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly path: string, public readonly body?: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}

export class SchemaError extends Error {
  constructor(public readonly path: string, detail: string) {
    super(`Unexpected response from ${path}: ${detail}`);
    this.name = 'SchemaError';
  }
}

/** The server's own words: a Laravel field error first, then `error`, then `message`. Never flattened to "error". */
export function messageOf(body: unknown, status: number): string {
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    if (b.errors && typeof b.errors === 'object') {
      const first = Object.values(b.errors as Record<string, unknown>)[0];
      if (Array.isArray(first) && typeof first[0] === 'string') return first[0];
    }
    if (typeof b.error === 'string') return b.error;
    if (typeof b.message === 'string') return b.message;
  }
  return `Request failed (${status})`;
}

/** A transport failure (no connection, unreachable server) as opposed to an answer from the server. */
export const isOffline = (e: unknown): boolean => !(e instanceof ApiError) && !(e instanceof SchemaError) && (e instanceof TypeError || (e instanceof Error && /network request failed|fetch failed|failed to connect|ConnectException|UnknownHost|timed? ?out/i.test(e.message)));

/** A sign-in screen's error text: the server's message, the offline message, or the error itself. */
export const authErrorMessage = (e: unknown, labels: Pick<AuthLabels, 'offline'>): string =>
  e instanceof ApiError ? e.message : isOffline(e) ? labels.offline : e instanceof Error ? e.message : String(e);

/**
 * The CTE server refuses a sign-up on an existing email without saying the account exists
 * (enumeration protection): 422 with this exact sentence on `errors.email`
 * (openshelf `AuthController::REGISTER_REFUSED`). The package turns it into "welcome back".
 */
export const REGISTER_REFUSED = 'We could not create an account with this email. If you already have one, sign in or use an email sign-in link.';

export function isReturningAccount(e: unknown): boolean {
  if (!(e instanceof ApiError) || e.status !== 422) return false;
  const errors = (e.body as { errors?: Record<string, unknown> } | undefined)?.errors;
  const email = errors && Array.isArray(errors.email) ? errors.email : [];
  const code = (e.body as { code?: unknown } | undefined)?.code;
  // The stable code (server one-app G1b) first; the sentence for servers before it.
  return code === 'register_refused' || code === 'account_exists' || email.includes(REGISTER_REFUSED);
}

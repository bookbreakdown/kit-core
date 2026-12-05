/**
 * The auth contract (kit 0.1.x). One CTE account, signed in inside each app (Sentio mf_286).
 * The package holds no brand copy: names and sentences come from `AuthConfig`.
 */

/** Google needs the web client id (the ID token's audience) and, on iOS, the iOS client id. */
export interface GoogleProviderConfig { webClientId: string; iosClientId: string | null }
/**
 * Apple on the web uses the Services ID and its registered return URL (default: this origin's /account route).
 * iOS uses the app's own bundle id, which the server accepts as an audience (config/<app>.php apple.bundle_id).
 */
export interface AppleProviderConfig { serviceId: string; redirectUri?: string | null }

/**
 * Which ways in this app offers. `null` means the provider is off: no button, never a broken one.
 * A provider whose config is incomplete (an empty client id) is treated as off by `enabledProviders`.
 */
export interface AuthProviders {
  password: boolean;
  magicLink: boolean;
  google: GoogleProviderConfig | null;
  apple: AppleProviderConfig | null;
}

export interface AuthBrand {
  /** The app's display name ("Ethiopian Bible"). */
  name: string;
  /** What the account is called in this app ("your Clear Text Editions account"). */
  accountName: string;
}

/** Every sentence the core may surface. Defaults are brand-neutral; a host overrides any of them. */
export interface AuthLabels {
  offline: string;
  signedOut: string;
  accountChanged: string;
  signInToContinue: string;
  /** Shown when a sign-up meets an email that already has an account: welcome back, sign in. */
  returningAccount: string;
}

export interface TwoFactorConfig {
  /** Send remember_device on the second step, so this device skips it next time (the server decides). */
  rememberDevice: boolean;
}

export interface AuthConfig {
  /** The account API's origin, e.g. https://my.cleartexteditions.com (no trailing slash needed). */
  apiBase: string;
  /** The vertical key, sent as X-App (born-with, never renamed). */
  app: string;
  brand: AuthBrand;
  providers: AuthProviders;
  twoFactor: TwoFactorConfig;
  labels?: Partial<AuthLabels>;
}

/** The bare user every sign-in answer carries. Hosts that need more pass `parseUser`. */
export interface AuthUser { id: number; name: string; email: string; [key: string]: unknown }

export interface TwoFactorMethod { key: string; label: string }

/** The second step a sign-in asked for: the default method and every method the account may use (API data). */
export interface Challenge { defaultMethod: string; methods: TwoFactorMethod[]; emailHint: string | null; emailSent: boolean }

/** One answer from login, register, magic link, 2FA verify, restore or Google exchange. */
export type AuthResult =
  | { kind: 'session'; token: string; trustedDevice: string | null; user: AuthUser; raw: Record<string, unknown> }
  | { kind: 'challenge'; challengeToken: string; challenge: Challenge }
  | { kind: 'deleted'; purgeAfter: string; restoreToken: string };

/** What a sign-up or sign-in flow ended in. `returning` = the email already has an account. */
export type AuthOutcome = AuthResult | { kind: 'returning'; email: string; message: string };

export interface PasswordSetupBegin { valid: true; hasPassword: boolean; totpEnrolled: boolean; totpSecret: string | null; totpQrUrl: string | null }

/** A key/value store the host already has (AsyncStorage, localStorage, the app's KvStore). */
export interface KvLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

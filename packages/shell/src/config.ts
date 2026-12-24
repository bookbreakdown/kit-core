import type { Theme, ThemeColors } from '@libraryofages/kit-core';
import type { AuthConfig, ExternalProvider } from '@libraryofages/auth';
import type { ReaderThemes } from '@libraryofages/reader';
import { parseConsumerConfig, type ConsumerConfig } from './consumer';

/**
 * One-app G5: the app shell as a template. An app is a `VerticalConfig` (this file's shape, a JSON file per vertical:
 * `vertical.json` + `theme.json`) plus content. Everything the shell renders is switched on here; the catalogue scope,
 * prices and offer copy live on the server (`config/<key>.php`), never in the app.
 *
 * Validated fail-fast: a missing or malformed required key throws `VerticalConfigError` listing every problem, at build
 * (the host's app config) and at boot (`parseVerticalConfig`). There is no default brand.
 */

/** The vertical key: born with the vertical, never renamed. The same string is `X-App`, the server's config name and the folder. */
export const VERTICAL_KEY = /^[a-z][a-z0-9]{1,63}$/;

export const SHELL_TABS = ['home', 'library', 'listen', 'daily', 'courses', 'account'] as const;
export type ShellTab = (typeof SHELL_TABS)[number];

export const HOME_SECTIONS = ['listenHero', 'library', 'daily', 'courses', 'account'] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

export const FEATURES = ['verseNumbers', 'treeToc', 'annotations', 'editions', 'readAlong', 'downloads', 'courses', 'daily', 'progressSync'] as const;
export type Feature = (typeof FEATURES)[number];

export interface VerticalIdentity {
  name: string;
  slug: string;
  scheme: string;
  android: { package: string };
  ios: { bundleIdentifier: string } | null;
  /** The web host the app's links open on (magic links, deep links). */
  linkHost: string | null;
  easProjectId: string | null;
}

export interface VerticalTheme {
  light: ThemeColors;
  dark: ThemeColors;
  /** Optional third reader theme; the light theme when absent. */
  sepia?: ThemeColors | null;
  fonts: { serif: string; sans: string };
  /** File names inside the vertical's folder (icon, splash, adaptive icon); the host's build reads them. */
  art: { icon: string; splash: string; adaptive: string };
}

export interface VerticalConfig {
  key: string;
  identity: VerticalIdentity;
  theme: VerticalTheme;
  features: Record<Feature, boolean>;
  shell: { tabs: ShellTab[]; home: HomeSection[] };
  content: { apiBase: string };
  auth: {
    nativeProviders?: ExternalProvider[];
    password: boolean;
    magicLink: boolean;
    google: { webClientId: string | null; iosClientId: string | null } | null;
    apple: { serviceId: string } | null;
  };
  /** Store product ids. Empty: the app sells nothing and never shows a buy button. Offer copy and prices come from the server. */
  store: { products: Array<{ key: string; play: string | null; appStore: string | null }> };
  legal: { privacy: string; terms: string; support: string };
  /** Words the shell shows that are the brand's (the account name in sign-in copy). Optional; neutral defaults. */
  copy?: { accountName?: string; tagline?: string; libraryTitle?: string; listeningTitle?: string } | null;
  /** Optional browser presentation. The same content surfaces remain available without it. */
  consumer?: ConsumerConfig;
}

export class VerticalConfigError extends Error {
  constructor(readonly problems: string[], readonly key: string | null) {
    super(`Vertical config${key ? ` "${key}"` : ''} is invalid:\n- ${problems.join('\n- ')}`);
    this.name = 'VerticalConfigError';
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const COLOR_KEYS = ['background', 'text', 'muted', 'accent', 'surface', 'border'] as const;
const OPTIONAL_COLOR_KEYS = ['highlight', 'onHighlight', 'onAccent', 'ornament', 'raised', 'selected', 'danger', 'scrim'] as const;

/**
 * Validate a vertical (its `vertical.json`, with `theme.json` merged in as `theme`). Throws `VerticalConfigError` with
 * every problem found; never fills a default for a required key.
 */
export function parseVerticalConfig(raw: unknown): VerticalConfig {
  const problems: string[] = [];
  const need = (cond: boolean, msg: string) => { if (!cond) problems.push(msg); };
  const r = isObj(raw) ? raw : {};
  if (!isObj(raw)) problems.push('the config is not an object');

  const key = typeof r.key === 'string' ? r.key : null;
  need(key !== null && VERTICAL_KEY.test(key), 'key: a lowercase slug of letters and digits (it is X-App and the server config name)');

  const str = (o: Obj, k: string, path: string, opts: { nullable?: boolean } = {}): string | null => {
    const v = o[k];
    if (v === null && opts.nullable) return null;
    if (typeof v !== 'string' || v.trim() === '') { problems.push(`${path}: required${opts.nullable ? ' (a string or null)' : ''}`); return null; }
    return v;
  };

  // identity
  const idn = isObj(r.identity) ? r.identity : (problems.push('identity: required'), {} as Obj);
  const identity: VerticalIdentity = {
    name: str(idn, 'name', 'identity.name') ?? '',
    slug: str(idn, 'slug', 'identity.slug') ?? '',
    scheme: str(idn, 'scheme', 'identity.scheme') ?? '',
    android: { package: isObj(idn.android) ? (str(idn.android, 'package', 'identity.android.package') ?? '') : (problems.push('identity.android.package: required'), '') },
    ios: idn.ios === null || idn.ios === undefined ? null
      : isObj(idn.ios) ? { bundleIdentifier: str(idn.ios, 'bundleIdentifier', 'identity.ios.bundleIdentifier') ?? '' } : (problems.push('identity.ios: an object or null'), null),
    linkHost: 'linkHost' in idn ? str(idn, 'linkHost', 'identity.linkHost', { nullable: true }) : (problems.push('identity.linkHost: required (a string or null)'), null),
    easProjectId: 'easProjectId' in idn ? str(idn, 'easProjectId', 'identity.easProjectId', { nullable: true }) : (problems.push('identity.easProjectId: required (a string or null)'), null),
  };

  // theme
  const th = isObj(r.theme) ? r.theme : (problems.push('theme: required (theme.json)'), {} as Obj);
  const colors = (v: unknown, path: string, required: boolean): ThemeColors | null => {
    if (v === null || v === undefined) { if (required) problems.push(`${path}: required`); return null; }
    if (!isObj(v)) { problems.push(`${path}: an object of colours`); return null; }
    const out: Partial<ThemeColors> = {};
    for (const c of COLOR_KEYS) { const s = str(v, c, `${path}.${c}`); if (s) out[c] = s; }
    for (const c of OPTIONAL_COLOR_KEYS) {
      if (v[c] === undefined || v[c] === null) continue;
      if (typeof v[c] !== 'string' || (v[c] as string).trim() === '') problems.push(`${path}.${c}: a colour string`); else out[c] = v[c] as string;
    }
    return out as ThemeColors;
  };
  const fonts = isObj(th.fonts) ? th.fonts : (problems.push('theme.fonts: required'), {} as Obj);
  const art = isObj(th.art) ? th.art : (problems.push('theme.art: required'), {} as Obj);
  const theme: VerticalTheme = {
    light: colors(th.light, 'theme.light', true) ?? ({} as ThemeColors),
    dark: colors(th.dark, 'theme.dark', true) ?? ({} as ThemeColors),
    sepia: colors(th.sepia, 'theme.sepia', false),
    fonts: { serif: str(fonts, 'serif', 'theme.fonts.serif') ?? '', sans: str(fonts, 'sans', 'theme.fonts.sans') ?? '' },
    art: { icon: str(art, 'icon', 'theme.art.icon') ?? '', splash: str(art, 'splash', 'theme.art.splash') ?? '', adaptive: str(art, 'adaptive', 'theme.art.adaptive') ?? '' },
  };

  // features: every switch stated, true or false (an unknown switch is an error, so a typo cannot silently do nothing)
  const fe = isObj(r.features) ? r.features : (problems.push('features: required'), {} as Obj);
  const features = {} as Record<Feature, boolean>;
  for (const f of FEATURES) {
    // Every switch is stated, progressSync included (STANDARDS.md: a capability missing from an app's configuration is a defect).
    if (typeof fe[f] !== 'boolean') problems.push(`features.${f}: true or false`); else features[f] = fe[f] as boolean;
  }
  for (const k of Object.keys(fe)) if (!(FEATURES as readonly string[]).includes(k)) problems.push(`features.${k}: not a shell feature (${FEATURES.join(', ')})`);

  // shell
  const sh = isObj(r.shell) ? r.shell : (problems.push('shell: required'), {} as Obj);
  const list = <T extends string>(v: unknown, allowed: readonly T[], path: string, allowEmpty = false): T[] => {
    if (!Array.isArray(v) || (!allowEmpty && v.length === 0)) { problems.push(`${path}: ${allowEmpty ? 'a list' : 'a non-empty list'}`); return []; }
    const out: T[] = [];
    for (const x of v) {
      if (!(allowed as readonly unknown[]).includes(x)) problems.push(`${path}: "${String(x)}" is not one of ${allowed.join(', ')}`);
      else if (out.includes(x as T)) problems.push(`${path}: "${String(x)}" is listed twice`);
      else out.push(x as T);
    }
    return out;
  };
  const tabs = list(sh.tabs, SHELL_TABS, 'shell.tabs');
  const home = list(sh.home, HOME_SECTIONS, 'shell.home', !tabs.includes('home'));
  // A tab or section for a feature that is off would be an empty screen: refuse it.
  for (const f of ['daily', 'courses'] as const) {
    if (features[f] === false && ((tabs as string[]).includes(f) || (home as string[]).includes(f))) problems.push(`shell: "${f}" is shown but features.${f} is false`);
  }

  // content
  const co = isObj(r.content) ? r.content : (problems.push('content: required'), {} as Obj);
  const apiBase = str(co, 'apiBase', 'content.apiBase');
  if (apiBase && !/^https?:\/\/[^/\s]+(\/[^\s]*)?$/.test(apiBase)) problems.push('content.apiBase: an http(s) URL');

  // auth
  const au = isObj(r.auth) ? r.auth : (problems.push('auth: required'), {} as Obj);
  for (const k of ['password', 'magicLink'] as const) if (typeof au[k] !== 'boolean') problems.push(`auth.${k}: true or false`);
  const nativeProviders = au.nativeProviders === undefined ? [] : au.nativeProviders;
  if (!Array.isArray(nativeProviders) || nativeProviders.some(p => p !== 'google' && p !== 'apple')
    || new Set(nativeProviders).size !== nativeProviders.length) problems.push('auth.nativeProviders: expected unique Google or Apple provider keys');
  const google = au.google === null ? null : isObj(au.google)
    ? { webClientId: str(au.google, 'webClientId', 'auth.google.webClientId', { nullable: true }), iosClientId: au.google.iosClientId === undefined ? null : str(au.google, 'iosClientId', 'auth.google.iosClientId', { nullable: true }) }
    : (problems.push('auth.google: an object or null'), null);
  const apple = au.apple === null ? null : isObj(au.apple) ? { serviceId: str(au.apple, 'serviceId', 'auth.apple.serviceId') ?? '' } : (problems.push('auth.apple: an object or null'), null);
  if (au.password === false && au.magicLink === false && !google && !apple) problems.push('auth: no way to sign in is enabled');

  // store
  const st = isObj(r.store) ? r.store : (problems.push('store: required'), {} as Obj);
  const products: VerticalConfig['store']['products'] = [];
  if (!Array.isArray(st.products)) problems.push('store.products: a list (empty: nothing is sold)');
  else st.products.forEach((p, i) => {
    if (!isObj(p)) { problems.push(`store.products[${i}]: an object`); return; }
    products.push({ key: str(p, 'key', `store.products[${i}].key`) ?? '', play: p.play == null ? null : str(p, 'play', `store.products[${i}].play`), appStore: p.appStore == null ? null : str(p, 'appStore', `store.products[${i}].appStore`) });
  });

  // legal
  const le = isObj(r.legal) ? r.legal : (problems.push('legal: required'), {} as Obj);
  const legal = { privacy: str(le, 'privacy', 'legal.privacy') ?? '', terms: str(le, 'terms', 'legal.terms') ?? '', support: str(le, 'support', 'legal.support') ?? '' };

  const copy = isObj(r.copy) ? {
    accountName: typeof r.copy.accountName === 'string' ? r.copy.accountName : undefined,
    tagline: typeof r.copy.tagline === 'string' ? r.copy.tagline : undefined,
    ...(typeof r.copy.listeningTitle === 'string' && r.copy.listeningTitle.trim() ? { listeningTitle: r.copy.listeningTitle } : {}),
    ...(typeof r.copy.libraryTitle === 'string' && r.copy.libraryTitle.trim() ? { libraryTitle: r.copy.libraryTitle } : {}),
  } : null;

  const consumer = parseConsumerConfig(r.consumer, problems);
  if (problems.length) throw new VerticalConfigError(problems, key);
  return {
    key: key!, identity, theme, features, shell: { tabs, home }, content: { apiBase: apiBase!.replace(/\/+$/, '') },
    auth: { nativeProviders: nativeProviders as ExternalProvider[], password: au.password as boolean, magicLink: au.magicLink as boolean, google, apple }, store: { products }, legal, copy,
    ...(consumer ? { consumer } : {}),
  };
}

/** `vertical.json` + `theme.json` → one validated config (the folder layout of `apps/cte/verticals/<key>/`). */
export function verticalFromFiles(vertical: unknown, theme: unknown): VerticalConfig {
  return parseVerticalConfig(isObj(vertical) ? { ...vertical, theme } : vertical);
}

/** The three reader themes from the vertical's tokens. Sepia is the vertical's own when given, else its light theme (the package has no colour values). */
export function readerThemes(cfg: VerticalConfig): ReaderThemes {
  const t = (name: string, colors: ThemeColors): Theme => ({ name, colors, fonts: cfg.theme.fonts });
  const sepia = cfg.theme.sepia ?? cfg.theme.light;
  return { light: t('light', cfg.theme.light), sepia: t('sepia', sepia), dark: t('dark', cfg.theme.dark) };
}

/** The shared auth package's config for this vertical: the providers on exactly as configured (a null id = no button). */
export function authConfig(cfg: VerticalConfig): AuthConfig {
  return {
    apiBase: cfg.content.apiBase,
    app: cfg.key,
    brand: { name: cfg.identity.name, accountName: cfg.copy?.accountName ?? 'your account' },
    providers: {
      password: cfg.auth.password,
      magicLink: cfg.auth.magicLink,
      google: cfg.auth.google && cfg.auth.google.webClientId ? { webClientId: cfg.auth.google.webClientId, iosClientId: cfg.auth.google.iosClientId } : null,
      apple: cfg.auth.apple,
    },
    twoFactor: { rememberDevice: true },
  };
}

/** Whether the vertical sells anything in this build: no store product ids, no buy button (the offer still explains). */
export function sells(cfg: VerticalConfig): boolean {
  return cfg.store.products.some((p) => !!(p.play || p.appStore));
}

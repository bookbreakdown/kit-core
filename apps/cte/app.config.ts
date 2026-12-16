import fs from 'fs';
import path from 'path';
import { sentryBuildConfig } from './crashReporting.config';

/**
 * The CTE host (one-app G5): one Expo project for every CTE vertical. `APP_VERTICAL=<key>` picks `verticals/<key>/`:
 * `vertical.json` (identity, features, shell, auth, store, legal), `theme.json` (colours, fonts, art file names) and
 * the art. No vertical has code of its own; adding one is a folder (SPEC "Adding a vertical").
 *
 * Fails the build on a missing vertical or a missing build key. The app validates the whole config again at boot
 * (`parseVerticalConfig`), and the kit's test lane validates every folder here (shell `verticals.test.ts`).
 *
 * `EXPO_PUBLIC_CTE_API_BASE` overrides `content.apiBase` for a dev build (the dev account server; an Android emulator
 * reaches the machine at 10.0.2.2). Nothing else is overridable.
 */
type Obj = Record<string, unknown>;

const EAS_OWNER = 'one-commerce-consulting';

const ANDROID_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.WAKE_LOCK',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  // Google Play Billing: the one-time unlock. Play Console only lets a one-time product be created once an uploaded
  // bundle declares it, so the host declares it explicitly.
  'com.android.vending.BILLING',
];

const ANDROID_BLOCKED_PERMISSIONS = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.WRITE_SETTINGS',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.RECORD_AUDIO',
  'android.permission.CAMERA',
  'android.permission.USE_BIOMETRIC',
  'android.permission.USE_FINGERPRINT',
  'android.permission.VIBRATE',
  'com.google.android.gms.permission.AD_ID',
];

function fail(msg: string): never {
  throw new Error(`apps/cte: ${msg}`);
}

function readJson(file: string): Obj {
  if (!fs.existsSync(file)) fail(`missing ${path.relative(__dirname, file)}`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Obj;
  } catch (e) {
    return fail(`${path.relative(__dirname, file)} is not JSON (${(e as Error).message})`);
  }
}

export default () => {
  const key = process.env.APP_VERTICAL;
  if (!key) fail('set APP_VERTICAL=<vertical key> (a folder under verticals/)');
  if (!/^[a-z][a-z0-9]{1,63}$/.test(key)) fail(`APP_VERTICAL "${key}" is not a vertical key`);
  const dir = path.join(__dirname, 'verticals', key);
  const vertical = readJson(path.join(dir, 'vertical.json'));
  const theme = readJson(path.join(dir, 'theme.json'));
  if (vertical.key !== key) fail(`verticals/${key}/vertical.json key is "${String(vertical.key)}", not "${key}"`);
  const identity = (vertical.identity ?? {}) as Obj;
  for (const k of ['name', 'slug', 'scheme']) if (typeof identity[k] !== 'string' || !identity[k]) fail(`verticals/${key}: identity.${k} is required`);
  const androidPackage = ((identity.android ?? {}) as Obj).package;
  if (typeof androidPackage !== 'string' || !androidPackage) fail(`verticals/${key}: identity.android.package is required`);
  const art = ((theme.art ?? {}) as Obj);
  const artPath = (k: string) => {
    const f = art[k];
    if (typeof f !== 'string' || !f) fail(`verticals/${key}: theme.art.${k} is required`);
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) fail(`verticals/${key}: theme.art.${k} names ${f}, which is not in the folder`);
    return `./verticals/${key}/${f}`;
  };
  const light = (theme.light ?? {}) as Obj;
  const apiBase = process.env.EXPO_PUBLIC_CTE_API_BASE || ((vertical.content ?? {}) as Obj).apiBase;
  if (process.env.CTE_BILLING_SANDBOX === '1') {
    const override = process.env.EXPO_PUBLIC_CTE_API_BASE;
    const origin = override ? new URL(override) : null;
    const loopback = origin?.hostname === '127.0.0.1' || origin?.hostname === 'localhost';
    if (!origin || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash
      || !((origin.protocol === 'https:' && origin.hostname.endsWith('.test')) || (loopback && origin.protocol === 'http:'))) {
      fail('a billing sandbox build requires EXPO_PUBLIC_CTE_API_BASE with an HTTPS .test or HTTP loopback origin');
    }
  }
  // Private upgrades use the store package and an explicit local version. EAS owns store numbering.
  const privateCode = process.env.CTE_PRIVATE_ANDROID_CODE;
  if (privateCode !== undefined && (!/^[1-9][0-9]{0,9}$/.test(privateCode) || Number(privateCode) > 2100000000
      || process.env.EAS_BUILD || process.env.EXPO_PUBLIC_CTE_API_BASE || process.env.CTE_BILLING_SANDBOX === '1')) {
    fail('private Android builds require a valid version code, local build and default API');
  }
  const ios = identity.ios as Obj | null;
  const sentry = sentryBuildConfig(key, process.env);
  const presentation = vertical.consumer as { hero?: { art?: { file?: unknown } } } | undefined;
  const consumerArt = presentation?.hero?.art?.file;
  let consumerArtwork: string | undefined;
  if (typeof consumerArt === 'string') {
    if (!/^[\w-]+\.(?:jpe?g|png|webp)$/i.test(consumerArt)) fail(`verticals/${key}: invalid consumer hero filename`);
    const file = path.join(dir, consumerArt);
    if (!fs.existsSync(file)) fail(`verticals/${key}: missing consumer hero ${consumerArt}`);
    const suffix = path.extname(file).slice(1).toLowerCase();
    consumerArtwork = `data:image/${suffix === 'jpg' ? 'jpeg' : suffix};base64,${fs.readFileSync(file).toString('base64')}`;
  }

  return {
    // Every CTE vertical's EAS project belongs to the business's Expo organisation, never a personal account.
    owner: EAS_OWNER,
    name: identity.name as string,
    slug: identity.slug as string,
    scheme: identity.scheme as string,
    // Store version (CFBundleShortVersionString / versionName). Must equal the App Store Connect version being prepared (1.0);
    // build numbers and versionCodes are EAS-managed (appVersionSource remote, autoIncrement).
    version: privateCode ? `1.0-playtest.${privateCode}` : '1.0',
    orientation: 'default',
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    platforms: ios ? ['android', 'ios', 'web'] : ['android', 'web'],
    icon: artPath('icon'),
    splash: { image: artPath('splash'), resizeMode: 'contain', backgroundColor: light.background as string },
    android: {
      package: androidPackage,
      ...(privateCode ? { versionCode: Number(privateCode) } : {}),
      adaptiveIcon: { foregroundImage: artPath('adaptive'), backgroundColor: light.background as string },
      // Store builds declare only what the app uses (Sentio 481): network, background narration (the player's
      // media foreground service) and Play Billing. Expo's managed extras and anything a library merges in are blocked; the Play
      // listing declares no advertising ID.
      permissions: ANDROID_PERMISSIONS,
      blockedPermissions: ANDROID_BLOCKED_PERMISSIONS,
      // No cleartext switch here: Expo has no such app-config key (G5 found it silently ignored). Debug builds allow plain
      // HTTP to the dev API (Expo's debug manifest); release builds talk HTTPS.
    },
    ...(ios ? {
      ios: {
        bundleIdentifier: ios.bundleIdentifier as string,
        supportsTablet: true,
        // HTTPS only, no custom crypto: exempt, so TestFlight does not stop each build for export compliance.
        config: { usesNonExemptEncryption: false },
        // Narration keeps playing with the screen locked or the app in the background (the kit player).
        infoPlist: { UIBackgroundModes: ['audio'] },
      },
    } : {}),
    web: { bundler: 'metro', output: 'single', name: identity.name as string, themeColor: light.accent as string },
    // @libraryofages/downloads: offline audio stays out of Android Auto Backup and device transfer (Sentio 505).
    plugins: ['expo-asset', './plugins/withWorkspaceBundle', '@libraryofages/downloads', ...sentry.plugins],
    // Embedded as JSON text: Expo's config processing turns a null into {} (seen at G5: `"ios": null` arrived as `{}` and
    // boot validation refused it). Text survives unchanged; the app parses it at boot.
    extra: {
      verticalJson: JSON.stringify({ ...vertical, content: { ...((vertical.content ?? {}) as Obj), apiBase } }),
      themeJson: JSON.stringify(theme),
      ...(sentry.runtime ? { crashReporting: sentry.runtime } : {}),
      ...(consumerArtwork ? { consumerArtwork } : {}),
      ...(identity.easProjectId ? { eas: { projectId: identity.easProjectId } } : {}),
    },
  };
};

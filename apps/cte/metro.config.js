const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');
const { createHash } = require('crypto');
const { existsSync, readFileSync } = require('fs');
const { sentryBuildConfig } = require('./crashReporting.config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const vertical = process.env.APP_VERTICAL || '';
const reporting = vertical ? sentryBuildConfig(vertical, process.env).runtime : null;
const config = reporting
  ? require('@sentry/react-native/metro').getSentryExpoConfig(projectRoot, {
    optionsFile: false,
    injectReleaseForWeb: false,
    enableSourceContextInDevelopment: false,
  })
  : getDefaultConfig(projectRoot);

// Expo embeds the selected vertical in its manifest module. Keep Metro transforms
// for two brands or staging origins from sharing that compiled manifest.
if (/^[a-z][a-z0-9]{1,63}$/.test(vertical)) {
  const variant = createHash('sha256');
  variant.update(JSON.stringify([vertical, process.env.EXPO_PUBLIC_CTE_API_BASE,
    process.env.EXPO_PUBLIC_CTE_SHARED_WEB_READER, process.env.CTE_BILLING_SANDBOX,
    reporting]));
  for (const name of ['vertical.json', 'theme.json']) {
    const location = path.join(projectRoot, 'verticals', vertical, name);
    if (existsSync(location)) variant.update(readFileSync(location));
  }
  config.cacheVersion = `${config.cacheVersion}-${variant.digest('hex')}`;
}

// Monorepo support (Comeback pattern): watch the workspace root so Metro follows
// the symlinked @libraryofages/* packages and sees edits inside packages/.
config.watchFolders = Array.from(new Set([...(config.watchFolders ?? []), monorepoRoot]));
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];
// Fixture texts are bundled as assets.
config.resolver.assetExts = [...config.resolver.assetExts, 'md'];

// A website pays for every kilobyte on a first visit: two tables its bundle does not need (phones keep both).
const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  if (platform === 'web') {
    if (name === 'entities') return { type: 'sourceFile', filePath: path.join(projectRoot, 'src/web/entities.js') };
    if (vertical && vertical !== 'aquinas' && name === './calendar.generated')
      return { type: 'sourceFile', filePath: path.join(projectRoot, 'src/web/noCalendar.js') };
  }
  return (resolve ?? context.resolveRequest)(context, name, platform);
};

// A website runs each module when it is first used, not all of them before the first page shows.
const transformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (entries, options, dependencies) => {
  const base = (await transformOptions?.(entries, options, dependencies)) ?? {};
  return options.platform === 'web' && !options.dev ? { ...base, transform: { ...base.transform, inlineRequires: true } } : base;
};

module.exports = config;

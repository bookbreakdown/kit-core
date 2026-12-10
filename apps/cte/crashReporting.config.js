function sentryBuildConfig(appVariant, env) {
  const prefix = `CTE_SENTRY_${appVariant.toUpperCase()}`;
  const dsn = env[`${prefix}_DSN`]?.trim();
  const project = env[`${prefix}_PROJECT`]?.trim();
  const organization = env.SENTRY_ORG?.trim();
  const environment = env.CTE_SENTRY_ENVIRONMENT?.trim();
  const required = env.CTE_SENTRY_REQUIRED === '1';
  const disabled = env.CTE_SENTRY_LOCAL_DISABLED === '1';
  const fail = message => { throw new Error(`apps/cte: ${message}`); };

  if (required && disabled) fail('Store builds require Sentry');
  if (disabled || (!required && !dsn && !project)) {
    return { runtime: null, plugins: [['./plugins/withNativeCrashReporting', { disabled }]] };
  }

  if (!dsn || !project || !organization || !environment) {
    return fail(`Sentry requires ${prefix}_DSN, ${prefix}_PROJECT, SENTRY_ORG and CTE_SENTRY_ENVIRONMENT`);
  }
  let url;
  try { url = new URL(dsn); } catch { return fail(`invalid ${prefix}_DSN`); }
  if (url.protocol !== 'https:' || !url.username || url.password || url.search || url.hash || !/\/\d+$/.test(url.pathname)) {
    return fail(`invalid ${prefix}_DSN`);
  }
  if (![project, organization, environment].every(value => /^[a-z0-9][a-z0-9_-]*$/i.test(value))) {
    return fail('invalid Sentry project, organization or environment');
  }
  // The native SDK and JS read their release and dist from the compiled application identifiers.
  for (const key of ['SENTRY_RELEASE', 'SENTRY_DIST', 'SENTRY_ENVIRONMENT']) {
    if (env[key]) fail(`remove ${key}; CTE uses its compiled build identity and CTE_SENTRY_ENVIRONMENT`);
  }
  if (env.SENTRY_PROJECT && env.SENTRY_PROJECT !== project) fail(`SENTRY_PROJECT conflicts with ${prefix}_PROJECT`);

  const runtime = { dsn, environment, appVariant };
  return {
    runtime,
    plugins: [
      // Expo runs native mods in reverse registration order. Check the SDK's generated hooks after it runs.
      ['./plugins/withNativeCrashReporting', { appVariant, required }],
      ['@sentry/react-native/expo', {
        organization, project, useNativeInit: false,
        options: { dsn, environment },
        experimental_android: { enableAndroidGradlePlugin: true, includeNativeSources: false },
      }],
    ],
  };
}

module.exports = { sentryBuildConfig };

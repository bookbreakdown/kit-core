const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const { sentryBuildConfig } = require('../crashReporting.config');
const { redactCrashEvent } = require('../src/redactCrashEvent.ts');
const profiles = require('../eas.json').build;

const prefix = app => `CTE_SENTRY_${app.toUpperCase()}`;
const fixtureDsn = () => `https://${randomUUID()}@example.invalid/1`;

test('store profile rejects missing, invalid or bypassed crash configuration', () => {
  assert.equal(profiles.store.env.CTE_SENTRY_REQUIRED, '1');
  const required = { CTE_SENTRY_REQUIRED: '1' };
  assert.throws(() => sentryBuildConfig('aquinas', required), /AQUINAS_DSN/);
  assert.throws(() => sentryBuildConfig('aquinas', { ...required, CTE_SENTRY_LOCAL_DISABLED: '1' }), /require Sentry/);
  assert.throws(() => sentryBuildConfig('aquinas', {
    ...required, CTE_SENTRY_AQUINAS_DSN: 'invalid', CTE_SENTRY_AQUINAS_PROJECT: 'aquinas',
    SENTRY_ORG: 'team', CTE_SENTRY_ENVIRONMENT: 'production',
  }), /invalid CTE_SENTRY_AQUINAS_DSN/);
  const local = sentryBuildConfig('aquinas', { CTE_SENTRY_LOCAL_DISABLED: '1' });
  assert.equal(local.runtime, null);
  assert.equal(local.plugins[0][1].disabled, true);
});

test('both builds use their own project and DSN and keep tokens out of Expo config', () => {
  const apps = ['aquinas', 'ethiopiancanon'];
  const secret = randomUUID();
  const env = { CTE_SENTRY_REQUIRED: '1', CTE_SENTRY_ENVIRONMENT: 'sandbox', SENTRY_ORG: 'team', SENTRY_AUTH_TOKEN: secret };
  for (const app of apps) {
    env[`${prefix(app)}_DSN`] = fixtureDsn();
    env[`${prefix(app)}_PROJECT`] = app;
  }
  for (const app of apps) {
    assert.equal(profiles[`sandbox-${app}`].env.CTE_SENTRY_ENVIRONMENT, 'sandbox');
    const config = sentryBuildConfig(app, env);
    assert.equal(config.plugins.find(([name]) => name === '@sentry/react-native/expo')[1].project, app);
    assert.deepEqual(config.runtime, { appVariant: app, dsn: env[`${prefix(app)}_DSN`], environment: 'sandbox' });
    assert.equal(JSON.stringify(config).includes(secret), false);
  }
});

test('event redaction preserves identity and the frames for symbolication', () => {
  const data = 'private-value';
  const result = redactCrashEvent({
    release: 'app@1+2', dist: '2', environment: 'sandbox',
    user: { id: data, email: data }, request: { cookies: data, url: data }, transaction: data,
    breadcrumbs: [{ message: data }], extra: { activity: data }, contexts: { custom: { activity: data } },
    tags: { account: data }, message: data,
    exception: { values: [{
      type: 'TypeError', value: data, module: data, mechanism: { type: 'onerror', data: { value: data } },
      stacktrace: { frames: [{ filename: `main.jsbundle?session=${data}`, function: 'openBook', lineno: 2, vars: { token: data } }] },
    }] },
  }, 'aquinas');
  assert.equal(JSON.stringify(result).includes(data), false);
  assert.equal(result.release, 'app@1+2');
  assert.equal(result.dist, '2');
  assert.equal(result.environment, 'sandbox');
  assert.deepEqual(result.tags, { app_variant: 'aquinas' });
  assert.deepEqual(result.exception.values[0].stacktrace.frames, [{ filename: 'main.jsbundle', function: 'openBook', lineno: 2 }]);
});

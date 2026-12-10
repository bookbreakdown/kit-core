const { withAppBuildGradle, withAppDelegate, withMainApplication, withXcodeProject } = require('expo/config-plugins');

const uploadDisablers = [
  'SENTRY_ALLOW_FAILURE', 'SENTRY_DISABLE_AUTO_UPLOAD',
  'SENTRY_DISABLE_NATIVE_DEBUG_UPLOAD', 'SENTRY_DISABLE_XCODE_DEBUG_UPLOAD',
];

function addAfter(contents, anchor, block) {
  if (contents.includes(block.trim())) return contents;
  if (contents.includes('RNSentrySDK.')) throw new Error('apps/cte: regenerate native files with expo prebuild --clean');
  if (!anchor.test(contents)) throw new Error('apps/cte: cannot install native Sentry startup hook');
  return contents.replace(anchor, match => `${match}\n${block}`);
}

function androidStartup(appVariant) {
  return `    io.sentry.react.RNSentrySDK.init(this) { options ->
      options.dist = BuildConfig.VERSION_CODE.toString()
      options.release = "$packageName@\${BuildConfig.VERSION_NAME}+\${options.dist}"
      options.isSendDefaultPii = false
      options.isSendClientReports = false
      options.isEnableAutoSessionTracking = false
      options.isEnableScopeSync = false
      options.isAttachScreenshot = false
      options.isAttachViewHierarchy = false
      options.isAttachRawTombstone = false
      options.logs.isEnabled = false
      options.metrics.isEnabled = false
      options.maxBreadcrumbs = 0
      options.beforeBreadcrumb = io.sentry.SentryOptions.BeforeBreadcrumbCallback { _, _ -> null }
      options.beforeSend = io.sentry.SentryOptions.BeforeSendCallback { event, _ ->
        event.user = null
        event.request = null
        event.breadcrumbs = null
        event.extras = null
        event.contexts.clear()
        event.transaction = null
        event.serverName = null
        event.fingerprints = null
        event.message = null
        event.tags = mapOf("app_variant" to "${appVariant}")
        event.exceptions?.forEach {
          it.value = null
          it.module = null
          it.mechanism?.data = null
        }
        event.threads?.forEach { it.name = null }
        event
      }
    }`;
}

function iosStartup(appVariant) {
  return `    RNSentrySDK.start { options in
      if let appId = Bundle.main.bundleIdentifier,
         let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
         let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String {
        options.dist = build
        options.releaseName = "\\(appId)@\\(version)+\\(build)"
      }
      options.sendDefaultPii = false
      options.sendClientReports = false
      options.enableAutoSessionTracking = false
      options.enableAutoBreadcrumbTracking = false
      options.enableNetworkBreadcrumbs = false
      options.enableLogs = false
      options.enableMetrics = false
      options.enableAppHangTracking = false
      options.attachScreenshot = false
      options.attachViewHierarchy = false
      options.maxBreadcrumbs = 0
      options.beforeBreadcrumb = { _ in nil }
      options.beforeSend = { event in
        event.user = nil
        event.request = nil
        event.breadcrumbs = nil
        event.extra = nil
        event.context = nil
        event.transaction = nil
        event.serverName = nil
        event.fingerprint = nil
        event.message = nil
        event.tags = ["app_variant": "${appVariant}"]
        event.exceptions?.forEach {
          $0.value = nil
          $0.module = nil
          $0.mechanism?.data = nil
        }
        event.threads?.forEach { $0.name = nil }
        return event
      }
    }`;
}

const iosUploadGuard = `
if [ -z "\${SENTRY_AUTH_TOKEN:-}" ]; then
  echo 'error: SENTRY_AUTH_TOKEN is required for this CTE build' >&2
  exit 1
fi
if ${uploadDisablers.map(name => `[ "\${${name}:-}" = true ]`).join(' || ')} || [ "\${SENTRY_COPY_OPTIONS_FILE:-}" = false ]; then
  echo 'error: This CTE build requires Sentry source maps, native symbols and startup configuration' >&2
  exit 1
fi
`;

const androidUploadGuard = `
gradle.taskGraph.whenReady { graph ->
    if (graph.allTasks.any { it.project == project && it.name =~ /(?i)(assemble|bundle|package).*release/ }) {
        if (!System.getenv('SENTRY_AUTH_TOKEN')?.trim()) {
            throw new GradleException('SENTRY_AUTH_TOKEN is required for this CTE build')
        }
        if (${JSON.stringify(uploadDisablers)}.any { System.getenv(it) == 'true' } || System.getenv('SENTRY_COPY_OPTIONS_FILE') == 'false') {
            throw new GradleException('This CTE build requires Sentry source maps, native symbols and startup configuration')
        }
    }
}
`;

function checkIosSymbolUpload(script) {
  return `CTE_SENTRY_SYMBOL_RESULT=$(
${script}
) || { printf '%s\\n' "$CTE_SENTRY_SYMBOL_RESULT"; exit 1; }
printf '%s\\n' "$CTE_SENTRY_SYMBOL_RESULT"
if printf '%s\\n' "$CTE_SENTRY_SYMBOL_RESULT" | grep -Eiq '^error: sentry-cli|no debug information files found'; then
  echo 'error: Sentry native symbol upload failed' >&2
  exit 1
fi
if [ ! -s "\${DWARF_DSYM_FOLDER_PATH}/\${DWARF_DSYM_FILE_NAME}/Contents/Resources/DWARF/\${EXECUTABLE_NAME}" ]; then
  echo 'error: the app dSYM is missing' >&2
  exit 1
fi
`;
}

module.exports = function withNativeCrashReporting(config, { appVariant, required, disabled }) {
  config = withMainApplication(config, mod => {
    if (!appVariant) return localNativeConfig(mod, disabled);
    if (mod.modResults.language !== 'kt') throw new Error('apps/cte: expected a Kotlin MainApplication for Sentry');
    mod.modResults.contents = addAfter(mod.modResults.contents, /^\s*super\.onCreate\(\)$/m, androidStartup(appVariant));
    return mod;
  });

  config = withAppDelegate(config, mod => {
    if (!appVariant) return localNativeConfig(mod, disabled);
    if (mod.modResults.language !== 'swift') throw new Error('apps/cte: expected a Swift AppDelegate for Sentry');
    const contents = mod.modResults.contents;
    const imports = contents.includes('import RNSentry') ? contents : `import RNSentry\n${contents}`;
    mod.modResults.contents = addAfter(imports, /didFinishLaunchingWithOptions\s+\w+:[^)]*\)\s*-> Bool \{/m, iosStartup(appVariant));
    return mod;
  });

  if (!appVariant) return config;

  config = withAppBuildGradle(config, mod => {
    let contents = mod.modResults.contents;
    const sentryPlugin = 'apply plugin: "io.sentry.android.gradle"';
    const androidPlugin = 'apply plugin: "com.android.application"';
    if (!contents.includes(sentryPlugin) || !contents.includes(androidPlugin) || !contents.includes('sentry.gradle.kts')
        || !contents.includes('autoUploadNativeSymbols = shouldSentryAutoUpload()')) {
      throw new Error('apps/cte: Android Sentry upload hooks are missing');
    }
    // Sentry checks for the Android plugin when applied. Expo's Sentry plugin inserts itself first.
    contents = contents.replace(`${sentryPlugin}\n`, '').replace(androidPlugin, `${androidPlugin}\n${sentryPlugin}`);
    mod.modResults.contents = contents;
    if (!required) return mod;

    const symbols = '            ndk { debugSymbolLevel "FULL" }';
    if (!contents.includes(symbols.trim())) {
      const releaseBlock = /^        release \{$/m;
      if (!releaseBlock.test(contents)) throw new Error('apps/cte: Android release build type is missing');
      mod.modResults.contents = contents.replace(releaseBlock, match => `${match}\n${symbols}`);
    }
    if (!contents.includes(androidUploadGuard.trim())) mod.modResults.contents += androidUploadGuard;
    return mod;
  });

  if (!required) return config;

  return withXcodeProject(config, mod => {
    for (const build of Object.values(mod.modResults.pbxXCBuildConfigurationSection())) {
      if (build.name === 'Release' && build.buildSettings) build.buildSettings.DEBUG_INFORMATION_FORMAT = '"dwarf-with-dsym"';
    }
    for (const [name, hook] of [
      ['Bundle React Native code and images', 'sentry-xcode.sh'],
      ['Upload Debug Symbols to Sentry', 'sentry-xcode-debug-files.sh'],
    ]) {
      const phase = mod.modResults.pbxItemByComment(name, 'PBXShellScriptBuildPhase');
      if (!phase?.shellScript?.includes(hook)) throw new Error(`apps/cte: iOS Sentry hook missing from ${name}`);
      let script;
      try { script = JSON.parse(phase.shellScript); }
      catch {
        // New phases are escaped by node-xcode but still have literal newlines before serialization.
        script = phase.shellScript.slice(1, -1).replace(/\\"/g, '"');
      }
      if (!script.includes(iosUploadGuard.trim())) {
        const guarded = hook === 'sentry-xcode-debug-files.sh' ? checkIosSymbolUpload(script) : script;
        phase.shellScript = JSON.stringify(iosUploadGuard + guarded);
      }
    }
    return mod;
  });
};

function localNativeConfig(mod, disabled) {
  if (!disabled) throw new Error('apps/cte: configure Sentry or explicitly set CTE_SENTRY_LOCAL_DISABLED=1 for local native builds');
  if (mod.modResults.contents.includes('RNSentrySDK.')) {
    throw new Error('apps/cte: regenerate existing Sentry native files with expo prebuild --clean');
  }
  return mod;
}

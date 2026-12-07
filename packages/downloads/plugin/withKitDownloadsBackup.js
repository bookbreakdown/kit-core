/**
 * Expo config plugin of @libraryofages/downloads (Sentio 505): downloaded audio stays out of device backups.
 *
 * Android: Auto Backup rules (Android 11 and lower: fullBackupContent; 12 and higher: dataExtractionRules, cloud backup
 * and device transfer) back up only shared preferences (never the SecureStore file), the same as expo-secure-store's own
 * rules, so an app that uses both loses nothing; give expo-secure-store `configureAndroidBackup: false` so it does not
 * warn about the rules being taken over. Because the rules name what is included, nothing in the file domain is backed
 * up, which keeps out `files/kit-downloads`, where FileSystemStorage keeps every download. An explicit
 * `<exclude domain="file" .../>` is not allowed here: Android lint (FullBackupContent, run by lintVitalRelease) fails
 * every release build when an exclude is not inside an included path (seen on the first EAS store build, 2026-12-06).
 *
 * iOS needs no config: the package's app delegate subscriber (ios/KitDownloadsBackupSubscriber.swift) marks
 * Documents/kit-downloads excluded from iCloud and device backups at every launch. Neither platform exposes the files
 * to the user (no UIFileSharingEnabled, no LSSupportsOpeningDocumentsInPlace, no share path in the kit).
 */
const fs = require('fs');
const path = require('path');
const { AndroidConfig, createRunOncePlugin, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const pkg = require('../package.json');
/** Must equal ROOT in src/storage/FileSystemStorage.ts. */
const DOWNLOADS_DIR = 'kit-downloads';
const BACKUP_RULES = 'kit_downloads_backup_rules';
const EXTRACTION_RULES = 'kit_downloads_data_extraction_rules';

const rules = [
  '    <include domain="sharedpref" path="."/>',
  '    <exclude domain="sharedpref" path="SecureStore"/>',
];

function backupRulesXml() {
  return ['<?xml version="1.0" encoding="utf-8"?>',
    '<!-- @libraryofages/downloads: Auto Backup rules for Android 11 and lower. Only shared preferences are included, so offline downloads are never backed up. -->',
    '<full-backup-content>', ...rules.map((r) => r.slice(2)), '</full-backup-content>', ''].join('\n');
}

function dataExtractionRulesXml() {
  return ['<?xml version="1.0" encoding="utf-8"?>',
    '<!-- @libraryofages/downloads: Android 12 and higher. Only shared preferences are included, so offline downloads are never backed up or transferred. -->',
    '<data-extraction-rules>', '  <cloud-backup>', ...rules, '  </cloud-backup>', '  <device-transfer>', ...rules, '  </device-transfer>',
    '</data-extraction-rules>', ''].join('\n');
}

/** Points the application at the kit's rules (pure: used by the plugin and its tests). */
function applyBackupRules(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  app.$['android:fullBackupContent'] = `@xml/${BACKUP_RULES}`;
  app.$['android:dataExtractionRules'] = `@xml/${EXTRACTION_RULES}`;
  return manifest;
}

const withKitDownloadsBackup = (config) => {
  config = withAndroidManifest(config, (c) => { applyBackupRules(c.modResults); return c; });
  config = withDangerousMod(config, ['android', async (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(path.join(dir, `${BACKUP_RULES}.xml`), backupRulesXml());
    await fs.promises.writeFile(path.join(dir, `${EXTRACTION_RULES}.xml`), dataExtractionRulesXml());
    return c;
  }]);
  return config;
};

module.exports = createRunOncePlugin(withKitDownloadsBackup, pkg.name, pkg.version);
module.exports.applyBackupRules = applyBackupRules;
module.exports.backupRulesXml = backupRulesXml;
module.exports.dataExtractionRulesXml = dataExtractionRulesXml;
module.exports.DOWNLOADS_DIR = DOWNLOADS_DIR;

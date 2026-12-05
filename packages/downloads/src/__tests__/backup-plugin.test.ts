/* eslint-disable @typescript-eslint/no-require-imports */
// Sentio 505: offline downloads are excluded from device backups and match the storage's own directory.
const plugin = require('../../plugin/withKitDownloadsBackup');

test('the plugin excludes the directory FileSystemStorage actually uses', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '../storage/FileSystemStorage.ts'), 'utf8');
  expect(source).toContain(`const ROOT = '${plugin.DOWNLOADS_DIR}';`);
  const swift = require('fs').readFileSync(require('path').join(__dirname, '../../ios/KitDownloadsBackupSubscriber.swift'), 'utf8');
  expect(swift).toContain(`static let directoryName = "${plugin.DOWNLOADS_DIR}"`);
  expect(swift).toContain('isExcludedFromBackup = true');
  const config = require('../../expo-module.config.json');
  expect(config.apple.appDelegateSubscribers).toEqual(['KitDownloadsBackupSubscriber']);
});

test('Android rules exclude downloads from cloud backup, device transfer and legacy backup, keeping secure-store rules', () => {
  const modern = plugin.dataExtractionRulesXml();
  for (const section of ['cloud-backup', 'device-transfer']) {
    const body = modern.split(`<${section}>`)[1].split(`</${section}>`)[0];
    expect(body).toContain('<exclude domain="file" path="kit-downloads/"/>');
    expect(body).toContain('<exclude domain="sharedpref" path="SecureStore"/>');
  }
  expect(plugin.backupRulesXml()).toContain('<exclude domain="file" path="kit-downloads/"/>');
  expect(plugin.backupRulesXml()).toContain('<full-backup-content>');
});

test('the manifest points the application at the kit rules, replacing other rules', () => {
  const manifest = { manifest: { application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'true', 'android:fullBackupContent': '@xml/secure_store_backup_rules' } }] } };
  plugin.applyBackupRules(manifest);
  expect(manifest.manifest.application[0].$).toMatchObject({
    'android:fullBackupContent': '@xml/kit_downloads_backup_rules',
    'android:dataExtractionRules': '@xml/kit_downloads_data_extraction_rules',
  });
});

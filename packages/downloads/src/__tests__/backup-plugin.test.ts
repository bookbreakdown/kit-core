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

/** Every include/exclude in a rules body, as [kind, domain, path]. */
function entries(body: string): string[][] {
  return [...body.matchAll(/<(include|exclude) domain="([^"]+)" path="([^"]*)"\/>/g)].map((m) => [m[1], m[2], m[3]]);
}

/** What Android lint's FullBackupContent check enforces: an exclude must sit inside an included path. */
function excludesInsideIncludes(list: string[][]): boolean {
  const includes = list.filter(([k]) => k === 'include');
  return list.filter(([k]) => k === 'exclude').every(([, d, p]) =>
    includes.some(([, id, ip]) => id === d && (ip === '.' || p === ip || p.startsWith(ip.endsWith('/') ? ip : `${ip}/`))));
}

test('Android rules back up only shared preferences, so downloads are out of cloud backup, device transfer and legacy backup', () => {
  const modern = plugin.dataExtractionRulesXml();
  const bodies = ['cloud-backup', 'device-transfer'].map((section) => modern.split(`<${section}>`)[1].split(`</${section}>`)[0]);
  const legacy = plugin.backupRulesXml();
  expect(legacy).toContain('<full-backup-content>');
  for (const body of [...bodies, legacy]) {
    const list = entries(body);
    // Only includes are backed up; no file-domain include means files/kit-downloads never is.
    expect(list.filter(([k]) => k === 'include')).toEqual([['include', 'sharedpref', '.']]);
    expect(list).toContainEqual(['exclude', 'sharedpref', 'SecureStore']);
    expect(list.some(([, d]) => d === 'file')).toBe(false);
    // Release builds run lintVitalRelease, which fails on an exclude outside an included path.
    expect(excludesInsideIncludes(list)).toBe(true);
  }
});

test('the manifest points the application at the kit rules, replacing other rules', () => {
  const manifest = { manifest: { application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'true', 'android:fullBackupContent': '@xml/secure_store_backup_rules' } }] } };
  plugin.applyBackupRules(manifest);
  expect(manifest.manifest.application[0].$).toMatchObject({
    'android:fullBackupContent': '@xml/kit_downloads_backup_rules',
    'android:dataExtractionRules': '@xml/kit_downloads_data_extraction_rules',
  });
});

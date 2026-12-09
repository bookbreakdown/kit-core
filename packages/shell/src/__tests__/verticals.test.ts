import fs from 'fs';
import path from 'path';
import { verticalFromFiles } from '../config';
import { checkAgreedConfiguration } from '../standards';

/**
 * Every vertical folder of the CTE host (apps/cte/verticals/<key>/) is a valid VerticalConfig, keyed by its folder, with
 * its art present: the test lane fails a broken vertical before any build does (the build checks again; boot checks again).
 */
const ROOT = path.resolve(__dirname, '../../../../apps/cte/verticals');
/**
 * Known open configuration defects (a ratchet, not an exemption): an unagreed "off" that is already in a vertical. Any
 * other problem fails; when a defect is fixed, its line must go (the test fails while a listed defect no longer occurs).
 */
const KNOWN_DEFECTS: Record<string, string[]> = {
  aquinas: ['features.downloads: off with no agreed row (STANDARDS.md agreed configuration)'],
};
const keys = fs.existsSync(ROOT) ? fs.readdirSync(ROOT).filter((d) => fs.statSync(path.join(ROOT, d)).isDirectory()) : [];

test('the host has its verticals folder', () => {
  expect(fs.existsSync(path.resolve(ROOT, '..', 'app.config.ts'))).toBe(true);
});

describe.each(keys.length ? keys : ['(none yet)'])('vertical %s', (key) => {
  if (key === '(none yet)') { test('no vertical folders yet', () => expect(keys).toEqual([])); return; }
  const dir = path.join(ROOT, key);
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

  test('vertical.json + theme.json validate, and the key is the folder name', () => {
    const cfg = verticalFromFiles(read('vertical.json'), read('theme.json'));
    expect(cfg.key).toBe(key);
  });

  test('every capability is stated and every "off" is agreed (STANDARDS.md agreed configuration)', () => {
    expect(checkAgreedConfiguration(read('vertical.json'))).toEqual(KNOWN_DEFECTS[key] ?? []);
  });

  test('privacy and terms open the app policies on the CTE account site, not the website policies (Sentio #673)', () => {
    // These links are baked into the store builds, so they must be the canonical app-policy URLs from the start.
    const legal = read('vertical.json').legal as Record<string, string>;
    expect(legal.privacy).toBe('https://my.cleartexteditions.com/privacy');
    expect(legal.terms).toBe('https://my.cleartexteditions.com/terms');
    expect(legal.support).toBe('https://my.cleartexteditions.com/help');
  });

  test('its art files are in the folder', () => {
    const art = read('theme.json').art as Record<string, string>;
    for (const f of Object.values(art)) expect(fs.existsSync(path.join(dir, f))).toBe(true);
  });
});

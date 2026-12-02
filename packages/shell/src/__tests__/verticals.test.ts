import fs from 'fs';
import path from 'path';
import { verticalFromFiles } from '../config';

/**
 * Every vertical folder of the CTE host (apps/cte/verticals/<key>/) is a valid VerticalConfig, keyed by its folder, with
 * its art present: the test lane fails a broken vertical before any build does (the build checks again; boot checks again).
 */
const ROOT = path.resolve(__dirname, '../../../../apps/cte/verticals');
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

  test('its art files are in the folder', () => {
    const art = read('theme.json').art as Record<string, string>;
    for (const f of Object.values(art)) expect(fs.existsSync(path.join(dir, f))).toBe(true);
  });
});

import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { ENGINE_SOURCE, chapterFromBlocks } from '@libraryofages/kit-core';
import { buildReaderDocument, themeVariables } from '../document';
import { renderChapterHtml } from '../markdown';
import { DEFAULT_SETTINGS } from '../useReaderSettings';

/**
 * Builds the real page document for EC Genesis 1 (the reader's iframe/WebView content, page engine included) for the
 * Chromium journey `e2e/anchors.spec.mjs`. With ANCHOR_E2E_OUT=<file.html> it is written there, plus `<file>.json`
 * holding the settings variables for a larger text size (the relayout step).
 */
const ec = JSON.parse(readFileSync(join(__dirname, '../../../kit-core/fixtures/timing/ec-v1-brenton-ch1-chapter.json'), 'utf8')).data as {
  chapter_label: string; verses: Array<{ anchor: string; display_number: string; text: string }>;
};
const theme = { name: 'light', colors: { background: '#fbf7ef', text: '#2a2118', muted: '#7a6a58', accent: '#8a5a1c', surface: '#f1e9da', border: '#d9ccb6', ornament: '#a0692a' }, fonts: { serif: 'Georgia, serif', sans: 'system-ui, sans-serif' } };

test('the Genesis 1 page document carries 31 verse anchors and the goToAnchor command', () => {
  const chapter = chapterFromBlocks(0, ec.chapter_label, [{ markdown: `### ${ec.chapter_label}`, path: '1' }, ...ec.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number }))]);
  const html = buildReaderDocument({ bodyHtml: renderChapterHtml(chapter.markdown), theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE });
  expect(html.match(/<sup class="v" data-anchor="/g)).toHaveLength(31);
  expect(html).toContain("case 'goToAnchor': goToAnchor(cmd.path); break;");
  const out = process.env.ANCHOR_E2E_OUT;
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, html);
    writeFileSync(`${out}.json`, JSON.stringify({ large: themeVariables(theme, { ...DEFAULT_SETTINGS, fontSize: DEFAULT_SETTINGS.fontSize + 10 }) }));
  }
});

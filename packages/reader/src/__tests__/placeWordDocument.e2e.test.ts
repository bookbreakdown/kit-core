import { mkdirSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { ENGINE_SOURCE } from '@libraryofages/kit-core';
import { buildReaderDocument, themeVariables } from '../document';
import { renderChapterHtml } from '../markdown';
import { DEFAULT_SETTINGS } from '../useReaderSettings';

/**
 * The page document of a plain-text chapter hundreds of pages long, for the Chromium journey `e2e/place-word.spec.mjs`.
 * With PLACE_E2E_OUT=<file.html> it is written there, plus `<file>.json` holding a larger text size.
 */
const theme = { name: 'light', colors: { background: '#fbf7ef', text: '#2a2118', muted: '#7a6a58', accent: '#8a5a1c', surface: '#f1e9da', border: '#d9ccb6', ornament: '#a0692a' }, fonts: { serif: 'Georgia, serif', sans: 'system-ui, sans-serif' } };
const table = `    +${'-'.repeat(60)}+\n    |${' '.repeat(60)}|\n    +${'-'.repeat(60)}+`;
const chapter = `### Everything\n\n${table}\n\n36. A printed number\n\n40. Another\n\n${Array.from({ length: 3000 }, (_, i) => `Paragraph ${i} ${'has ordinary words in it that fill the page '.repeat(4)}mark${i}.`).join('\n\n')}`;

test('a plain-text chapter: printed list numbers, wrapping tables, and the goToWord command', () => {
  const html = buildReaderDocument({ bodyHtml: renderChapterHtml(chapter), theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE });
  expect(html).toMatch(/<li [^>]*value="36"/);
  expect(html).toMatch(/<li [^>]*value="40"/);
  expect(renderChapterHtml('1. a\n1. b')).not.toContain('value=');
  expect(html).toMatch(/#column pre \{ white-space: pre-wrap; overflow-wrap: anywhere;/);
  expect(html).toContain("case 'goToWord': goToWord(cmd.word); break;");
  const out = process.env.PLACE_E2E_OUT;
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, html);
    writeFileSync(`${out}.json`, JSON.stringify({ large: themeVariables(theme, { ...DEFAULT_SETTINGS, fontSize: DEFAULT_SETTINGS.fontSize + 8 }) }));
  }
});

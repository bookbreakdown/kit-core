import { mkdirSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { deflateSync } from 'zlib';
import { ENGINE_SOURCE } from '@libraryofages/kit-core';
import { buildReaderDocument } from '../document';
import { chapterBlockPaths, renderChapterHtml } from '../markdown';
import { chapterBlockKeys } from '../readAlong';
import { DEFAULT_SETTINGS } from '../useReaderSettings';

/**
 * A chapter with pictures and tables, for the Chromium journey `e2e/pictures.spec.mjs`.
 * With PICTURES_E2E_OUT=<file.html> the page document is written there.
 */
const theme = { name: 'light', colors: { background: '#fbf7ef', text: '#2a2118', muted: '#7a6a58', accent: '#8a5a1c', surface: '#f1e9da', border: '#d9ccb6', ornament: '#a0692a' }, fonts: { serif: 'Georgia, serif', sans: 'system-ui, sans-serif' } };
const crc = (b: Uint8Array) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
/** A one-colour PNG of this size. */
const picture = (w: number, h: number) => {
  const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: Uint8Array | number[]) => { const body = [...type].map((c) => c.charCodeAt(0)).concat(Array.from(data)); return [...u32(data.length), ...body, ...u32(crc(Uint8Array.from(body)))]; };
  const bytes = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...u32(w), ...u32(h), 1, 0, 0, 0, 0]), ...chunk('IDAT', deflateSync(new Uint8Array((Math.ceil(w / 8) + 1) * h))), ...chunk('IEND', [])];
  return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
};
const text = (n: number) => Array.from({ length: n }, (_, i) => `Paragraph ${i} ${'has ordinary words in it that fill the page '.repeat(4)}.`).join('\n\n');
const chapter = `### Plates

${text(3)}

![A wide map](${picture(2400, 1200)})

${text(2)}

![A tall plate](${picture(900, 2600)} "loa-plate-2-900-2600")

*The plate's caption.*

![T](${picture(120, 120)} "loa-initial-1-120-120")he first letter is a picture.

| Year | Ship |
| --- | --- |
${Array.from({ length: 40 }, (_, i) => `| 17${10 + i} | The ship number ${i} with a long name | cargo${i} |`).join('\n')}

${text(4)}`;

test('tables keep every cell, and their rows; other text with a bar in it is left alone', () => {
  const html = renderChapterHtml('| a | b |\n|---|:-:|\n| 1 | 2 | 3 | 4 |\n| 5 | x \\| y |');
  expect(html.match(/<th[ >]/g)).toHaveLength(4);
  for (const cell of ['1', '2', '3', '4', '5', 'x | y']) expect(html).toMatch(new RegExp(`<td[^>]*>${cell.replace('|', '\\|')}</td>`));
  expect(renderChapterHtml('| a | b |\n|---|---|\n| 1 | 2 |').match(/<th[ >]/g)).toHaveLength(2);
  expect(renderChapterHtml('```\n| a |\n|---|\n| 1 | 2 |\n```')).toContain('| a |\n|---|\n| 1 | 2 |');
  // In a list or a quote, with Windows line ends, and with other text straight under it.
  const list = '- item\n\n  | a | b |\n  |---|---|\n  | 1 | 2 | 3 |\n\nAfter';
  expect(renderChapterHtml(list)).toContain('<td>3</td>');
  expect(chapterBlockPaths(list)).toHaveLength(chapterBlockKeys(list).length);
  expect(renderChapterHtml('> | a | b |\n> |---|---|\n> | 1 | 2 | 3 |')).toContain('<td>3</td>');
  expect(renderChapterHtml('| a | b |\r\n|---|---|\r\n| 1 | 2 | 3 |')).toContain('<td>3</td>');
  expect(renderChapterHtml('| a | b |\n|---|---|\n| 1 | 2 |\n> x | y | z').match(/<th[ >]/g)).toHaveLength(2);
  const fenced = '| a |\n|---|\n| 1 | 2 |';
  expect(renderChapterHtml(`| a | b |\n|---|---|\n| 1 | 2 |\n\`\`\`\n${fenced}\n\`\`\``)).toContain(fenced);
  expect(renderChapterHtml('one | two\n\nthree | four | five')).not.toContain('<table');
});

test('the page document', () => {
  const out = process.env.PICTURES_E2E_OUT;
  const html = buildReaderDocument({ bodyHtml: renderChapterHtml(chapter), theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE });
  expect(html.match(/<img [^>]*src=/g)).toHaveLength(3);
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, html); }
});

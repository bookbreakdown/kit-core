import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { ENGINE_SOURCE, chapterFromBlocks, splitBlocks, type BlockRole } from '@libraryofages/kit-core';
import { buildReaderDocument, themeVariables } from '../document';
import { chapterBlockPaths, renderChapterHtml } from '../markdown';
import { DEFAULT_SETTINGS } from '../useReaderSettings';

const ROLES: BlockRole[] = ['scripture', 'prayer', 'reflection', 'quote', 'parallel', 'question', 'answer'];
const theme = { name: 't', colors: { background: 'paper', text: 'ink', muted: 'ash', accent: 'ember', surface: 'card', border: 'line', ornament: 'gilt' }, fonts: { serif: 'Serif Face', sans: 'Sans Face' } };

describe('block roles and holds in the page document (chunk 3b.2)', () => {
  test.each(ROLES)('role %s: the block carries data-role and its anchor; the marker draws nothing', (role) => {
    const ch = chapterFromBlocks(0, 'L', [{ markdown: `A ${role} block.`, path: `L4.${role}`, role }]);
    const html = renderChapterHtml(ch.markdown);
    expect(html).toMatchSnapshot();
    expect(html).toBe(`<p data-role="${role}" data-path="L4.${role}" class="mb-4">A ${role} block.</p>\n`);
  });

  test('a role on a verse keeps the verse number; a role on a heading styles the heading', () => {
    const ch = chapterFromBlocks(0, 'Ps', [
      { markdown: '### Psalm 50', path: '50', role: 'prayer' },
      { markdown: 'Have mercy upon me, O God.', path: '50:1', verse: true, role: 'prayer' },
    ]);
    const html = renderChapterHtml(ch.markdown);
    expect(html).toMatchSnapshot();
    expect(chapterBlockPaths(ch.markdown)).toEqual(['50', '50:1']);
  });

  test('a hold: the notice text in place of the range, both ends addressable, no marker text drawn', () => {
    const ch = chapterFromBlocks(0, 'Genesis 1', [
      { markdown: 'And God said, Let there be light.', path: '1:3', verse: true },
      { markdown: 'Verses 5 to 9 are not in this edition.', hold: { from: '1:5', to: '1:9' } },
      { markdown: 'Verse 12 is not in this edition.', hold: { from: '1:12' } },
    ]);
    const html = renderChapterHtml(ch.markdown);
    expect(html).toMatchSnapshot();
    expect(html).toContain('<p class="hold mb-4" data-hold="1:5~1:9" data-hold-to="1:9" data-path="1:5">Verses 5 to 9 are not in this edition.</p>');
    expect(html).toContain('<p class="hold mb-4" data-hold="1:12" data-path="1:12">Verse 12 is not in this edition.</p>');
    expect(html).not.toMatch(/\{hold:|\{\./);
    expect(chapterBlockPaths(ch.markdown)).toEqual(['1:3', '1:5', '1:12']);
  });

  test('an unknown role is dropped (plain block), its marker never shown; Markdown from a download renders the same', () => {
    const md = '{.sermon}{#L1}Plain words.\n\n{.prayer}{#L2}Lord, have mercy.';
    expect(renderChapterHtml(md)).toBe('<p data-path="L1" class="mb-4">Plain words.</p>\n<p data-role="prayer" data-path="L2" class="mb-4">Lord, have mercy.</p>\n');
    expect(splitBlocks(md).map((b) => b.role ?? null)).toEqual([null, 'prayer']);
  });

  test('the page styles for roles, holds and note marks use the theme\'s variables only', () => {
    const doc = buildReaderDocument({ bodyHtml: '', theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE });
    const rules = doc.split('\n').filter((l) => /data-role=|\.hold|\.an[ [{]|#dim/.test(l) && l.includes('{')).map((l) => l.trim());
    expect(rules).toMatchSnapshot();
    expect(themeVariables(theme, DEFAULT_SETTINGS)).toContain('--surface: card; --border: line');
    expect(themeVariables(theme, DEFAULT_SETTINGS)).toContain('--serif: Serif Face; --sans: Sans Face');
  });
});

/** Every source file of the package, outside tests. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === '__tests__' ? [] : sources(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

test('no colour literal in the reader package: hex, rgb/rgba/hsl, or a named colour (colours come from the host theme)', () => {
  const NAMED = /\b(?:black|white|red|green|blue|gray|grey|yellow|orange|purple|pink|brown|silver|gold|navy|teal|maroon)\b/;
  const offenders: string[] = [];
  for (const file of sources(join(__dirname, '..'))) {
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$|^\s*\*.*$|\/\*.*?\*\//g, '');
      if (/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/.test(code) || /(?:color|background|border)[^;]*:\s*['"]?[^;'"]*/.test(code) && NAMED.test(code)) {
        offenders.push(`${file.split('/src/')[1]}:${i + 1}: ${line.trim().slice(0, 120)}`);
      }
    });
  }
  expect(offenders).toEqual([]);
});

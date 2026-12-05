import { readFileSync } from 'fs';
import { join } from 'path';
import { followAt, fromLoaAlignment, paragraphKey, parseBook, resolveTiming, timingAnchors, timingTokens } from '@libraryofages/kit-core';
import { documentBlockKeys } from '../readAlong';

const FIX = join(__dirname, '../../../kit-core/fixtures/timing');

// Real LOA files pulled read-only 2026-12-01: the book body as the CDN serves it and the published chapter-2 alignment.
test('LOA alignment v1 remains available for diagnostics but cannot drive read-along', () => {
  const doc = parseBook(readFileSync(join(FIX, 'loa-the-science-of-getting-rich.md'), 'utf8'), 'The Science of Getting Rich', 'legacy-h3-v1');
  expect(doc.chapters).toHaveLength(17);
  const timing = fromLoaAlignment(JSON.parse(readFileSync(join(FIX, 'loa-the-science-of-getting-rich-ch2-alignment.json'), 'utf8')))!;
  const paths = documentBlockKeys(doc);
  const tokens = resolveTiming(timing, paths);
  expect(timingTokens(timing, paths)).toEqual([]);
  // The narrator reads the chapter heading first (0-0.58 s). The reader draws chapter titles from the document, not as a
  // body block, so that one cue has no block by design. The other legacy cues can still be examined diagnostically.
  const heading = paragraphKey('### Chapter 1');
  expect(timing.cues[0][2]).toBe(heading);
  expect(tokens).toHaveLength(timing.cues.length - 1);
  const anchors = timingAnchors(timing).filter((a) => a.path !== heading);
  expect(anchors).toHaveLength(15);
  for (const a of anchors) expect(paths.some((p) => p.includes(a.path))).toBe(true);
  const chapters = new Set(tokens.map((t) => t[3]));
  expect(chapters.size).toBe(1);
  const blocks = tokens.map((t) => t[4] as number);
  expect([...blocks].sort((a, b) => a - b)).toEqual(blocks);
  expect(followAt(tokens, tokens[3][1] + 0.01)).toEqual(expect.objectContaining({ block: tokens[3][4] }));
  expect(followAt(tokens, tokens[3][1] + 0.01)?.word).toBeUndefined();
});

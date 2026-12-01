/**
 * Test-only: maps the live EC volume and chapter payloads (guest GETs, 2026-12-01) to the kit-core `Work` and `BookDocument`
 * shapes, the way the content API (G4) will emit them. Kept out of kit-core (no per-app adapters in the kit; G3a deviation 4).
 *
 * Ids: EC's API does not expose the Gate-1 registry ids yet, so the fixture writes `bk_ec_v<vol>` and `ed_ec_<edition_key>`;
 * G4 emits the real `bk_`/`ed_` ids. Paths: a Brenton/KJV chapter heading is `<chapter>` and each verse `<chapter>:<verse>`
 * (G3a); the summary's sections are numbered by the chapter they retell (EC `display_number`), so each section's path is
 * that chapter number. The summary's opening and closing paragraphs (no number) are `intro.<n>` and `after.<n>`.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { chapterFromBlocks } from '../../src/anchors';
import type { BookDocument, Edition, Work } from '../../src/types';

const DIR = __dirname;
export const ecJson = (name: string) => JSON.parse(readFileSync(join(DIR, name), 'utf8')).data;

interface EcVerse { chapter: number; verse: number; display_number: string; anchor: string; text: string }
interface EcChapter { edition: { edition_key: string; label: string }; chapter: number; chapter_label: string; verses: EcVerse[] }
interface EcVolume { vol_no: number; title: string; default_edition_key: string;
  sources: Array<{ edition_key: string; label: string; edition_label: string }>;
  ways: Array<{ key: string; title: string; edition_key: string; subtitle: string }> }

const edId = (key: string) => `ed_ec_${key}`;

/** The work and its editions: every source text, the summary (from the volume's "ways"), and one parallel edition. */
export function ecWork(volume: EcVolume = ecJson('ec-volume-1.json')): Work {
  const texts: Edition[] = volume.sources.map((s) => ({ id: edId(s.edition_key), label: s.label, kind: 'text', description: s.edition_label }));
  const summaries: Edition[] = volume.ways.filter((w) => w.key === 'summary')
    .map((w) => ({ id: edId(w.edition_key), label: w.title, kind: 'summary', description: w.subtitle }));
  // EC serves no parallel edition yet; this one is the kit feature's first use (Brenton beside the KJV).
  const parallel: Edition = { id: edId('v1-brenton+kjv'), label: 'Brenton and the King James, side by side', kind: 'parallel',
    parallelOf: [edId('v1-brenton'), edId('v1-kjv')] };
  return { id: `bk_ec_v${volume.vol_no}`, title: volume.title, editions: [...texts, ...summaries, parallel], defaultEditionId: edId(volume.default_edition_key) };
}

/** A verse-numbered edition (Brenton, KJV) from its chapter payloads. */
export function ecTextDocument(edition: string, chapters: number[], revisionId: string): BookDocument {
  const docs = chapters.map((n) => ecJson(`ec-${edition}-ch${n}.json`) as EcChapter);
  return {
    title: 'Genesis', finishChapterIndex: null, revisionId,
    chapters: docs.map((d, i) => chapterFromBlocks(i, d.chapter_label, [
      { markdown: `### ${d.chapter_label}`, path: String(d.chapter) },
      ...d.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number || true })),
    ])),
  };
}

/** The summarized version: one chapter, one section per retold chapter (its path is that chapter's number). */
export function ecSummaryDocument(revisionId: string): BookDocument {
  const d = ecJson('ec-v1-summary-ch1.json') as EcChapter;
  const firstSection = d.verses.findIndex((v) => v.display_number !== '');
  let intro = 0, after = 0;
  const blocks = d.verses.map((v, i) => {
    if (v.display_number) return { markdown: v.text, path: v.display_number, verse: true };
    return i < firstSection ? { markdown: v.text, path: `intro.${++intro}` } : { markdown: v.text, path: `after.${++after}` };
  });
  return { title: 'Genesis', finishChapterIndex: null, revisionId,
    chapters: [chapterFromBlocks(0, d.chapter_label, [{ markdown: `### ${d.chapter_label}` }, ...blocks])] };
}

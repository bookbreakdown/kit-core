/**
 * Test-only: maps the live EC annotations payload to the kit-core `Annotation` shape, the way the content API (G4) will emit
 * it. Kept out of kit-core (no per-app adapters in the kit; see G3a deviation 4). Access comes from the server's own fields.
 */
import type { Annotation } from '../../src/types';

export interface EcNote {
  id: number; category: string; title: string; text: string | null; audio_url: string | null; locked: boolean;
  locked_label: string | null; anchor: { chapter: number; verse: number; word_start: number; word_end: number; quote: string };
}
export interface EcOffer { key: string; cta: string; title: string; body: string }

export function ecAnnotation(n: EcNote, revisionId: string, offer: EcOffer | null): Annotation {
  return {
    id: String(n.id),
    anchor: { editionRevisionId: revisionId, path: `${n.anchor.chapter}:${n.anchor.verse}` },
    words: { start: n.anchor.word_start, end: n.anchor.word_end },
    category: n.category,
    title: n.title,
    body: n.text,
    audioUrl: n.audio_url,
    quote: n.anchor.quote,
    access: n.locked ? { state: 'locked', offerKey: offer?.key ?? null, label: n.locked_label } : { state: 'free' },
  };
}

/** The server's lock for one note (`EcAccessRule::note()` for a viewer outside the free share). */
export function ecLock(n: EcNote): EcNote {
  return { ...n, locked: true, text: null, audio_url: null, locked_label: 'Part of the full app' };
}

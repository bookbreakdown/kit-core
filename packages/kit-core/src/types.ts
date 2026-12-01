/**
 * Contract types shared by every kit package and adopted by any backend that
 * feeds them. See docs/contracts.md. No runtime code lives here.
 */

export interface ThemeColors {
  background: string;
  text: string;
  muted: string;
  accent: string;
  surface: string;
  border: string;
  /** Optional tokens. A component that uses one falls back to a base token when it is absent. */
  /** Fill for the spoken word or heading during read-along (fallback: surface). */
  highlight?: string;
  /** Text on `highlight` (fallback: text). */
  onHighlight?: string;
  /** Text and icons on an `accent` fill (fallback: background). */
  onAccent?: string;
  /** Secondary decorative colour: verse numbers, note marks, captions (fallback: accent). */
  ornament?: string;
  /** Cards, sheets and option lists raised above `surface` (fallback: surface). */
  raised?: string;
  /** A selected row or option (fallback: surface). */
  selected?: string;
  /** Error text (fallback: accent). */
  danger?: string;
  /** Translucent backdrop behind a sheet (no fallback: no backdrop). */
  scrim?: string;
}

export interface ThemeFonts {
  serif: string;
  sans: string;
}

export interface Theme {
  name: string;
  colors: ThemeColors;
  fonts: ThemeFonts;
}

/** A place in an edition revision: what positions, notes, timings and links point at (see anchors.ts). */
export interface Anchor { editionRevisionId: string; path: string }

/** One top-level block of a chapter, in render order. `path` is its structural anchor, born with the revision. */
export interface ChapterBlock {
  /** The block's Markdown, anchor markers included (it is a slice of the chapter's `markdown`). */
  markdown: string;
  path?: string;
}

export interface Chapter {
  index: number;
  title: string;
  markdown: string;
  wordCount: number;
  headingLevel?: number;
  partTitle?: string | null;
  /** Structured chapters only: the top-level blocks with their anchors (the same blocks the Markdown renders). */
  blocks?: ChapterBlock[];
}

/** A node of the navigation tree (book › chapter, Part › Question › Article). */
export interface TocNode {
  /** Stable within the document: the anchor path when it has one, else a chapter or part key. */
  id: string;
  title: string;
  /** The chapter the node opens (its first chapter for a group). */
  chapterIndex: number;
  /** The anchor the node opens at, when it is not the chapter's start. */
  path?: string;
  children: TocNode[];
}

export interface BookDocument {
  title: string;
  chapters: Chapter[];
  /** Index of the last main-text chapter, or null when the host has not said. */
  finishChapterIndex: number | null;
  chapterContract?: import('./chapter-contract').ChapterContract;
  contentRevision?: string | null;
  /** The edition revision the anchor paths belong to (`ec:<text_edition_version_id>`, `loa:<text_id>`, a registry id). */
  revisionId?: string | null;
  /** The navigation tree when the host has one; otherwise it is built from the chapters (`bookToc`). */
  toc?: TocNode[];
}

export type TrackSource =
  | { kind: 'url'; url: string }
  | { kind: 'file'; path: string };

export interface Track {
  id: string;
  index: number;
  title: string;
  source: TrackSource;
  durationSeconds: number;
  artworkUrl?: string;
  /** Supplied by the host; retried when the selected artwork image cannot load. */
  artworkFallbackUrl?: string;
  backMatter: boolean;
  /** Set by the host for tracks it lists but will not play (locked chapters); the player refuses them. */
  blocked?: boolean;
}

export interface Playlist {
  id: string;
  title: string;
  tracks: Track[];
  finishTrackIndex: number | null;
}

export interface ManifestFile {
  url: string;
  byteSize: number;
  /** Null when the server could not hash the object (large audio); size still verifies. */
  sha256: string | null;
}

export interface ManifestChapter extends ManifestFile {
  chapterNumber: number;
  title: string;
  durationSeconds: number;
  backMatter: boolean;
}

export interface ManifestVoice {
  playlistFingerprint?: string;
  voice: string;
  label: string;
  chapters: ManifestChapter[];
}

export interface BundleManifest {
  id: string;
  title: string;
  contentRevision?: string | null;
  chapterContract?: import('./chapter-contract').ChapterContract;
  /** Null for an audiobook-only title: no readable body or synthetic text bundle exists. */
  content: (ManifestFile & { wordCount: number }) | null;
  cover: ManifestFile | null;
  /** Square audiobook artwork. Omitted by older hosts; null means deliberately no square cover. */
  audioCover?: ManifestFile | null;
  voices: ManifestVoice[];
  gated: boolean;
  /** Host-issued principal binding; null on explicitly public resources. Undefined is legacy/unverified. */
  offlineOwnerKey?: string | null;
  /** Explicit host resource policy, absent on legacy downloads. */
  offlinePolicyVersion?: number;
  /** ISO-8601 instant, or null when the content never expires. */
  offlineValidUntil: string | null;
  finishChapterIndex: number | null;
}

export interface ReadingPosition {
  chapterIndex: number;
  /** 0–100 within the chapter; canonical across devices. */
  offsetPct: number;
  /** Device-specific page within the chapter, when known. */
  pageIndex: number | null;
  /** The structural anchor at the top of the page, when the text has anchors; restored before offsetPct. */
  anchor?: Anchor | null;
}

export interface PositionStore {
  load(bookId: string): Promise<ReadingPosition | null>;
  save(bookId: string, position: ReadingPosition): Promise<void>;
}

export interface ListeningPosition {
  trackIndex: number;
  positionSeconds: number;
  rate: number;
}

export interface ProgressStore {
  load(playlistId: string): Promise<ListeningPosition | null>;
  save(playlistId: string, position: ListeningPosition): Promise<void>;
}

export type ValidityVerdict =
  | { ok: true }
  | { ok: false; reason: 'expired' | 'lapsed' | 'locked' };

export interface ValidityPolicy {
  isPlayable(manifest: BundleManifest, now: Date): ValidityVerdict;
}

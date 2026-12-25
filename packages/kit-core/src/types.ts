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

/**
 * What a block is, styled by the theme in the page (one-app G3b). Unknown roles are ignored (the block renders plain).
 * `parallel` (G3c) is the second text of a parallel edition, drawn under the block it stands beside.
 * `question` / `answer` (G3d) are a Q&A reveal: the answer blocks after a question stay covered until the reader taps them
 * (or the narration reaches them).
 */
export type BlockRole = 'scripture' | 'prayer' | 'reflection' | 'quote' | 'parallel' | 'question' | 'answer';

/**
 * A hold: a range of the work that this edition does not carry (a coverage notice). The block's Markdown is the notice
 * text shown in its place; `from`/`to` are the paths of the range, so "Go to" a held verse lands on the notice.
 */
export interface Hold {
  from: string;
  /** The last path held; absent or equal to `from` for a single block. */
  to?: string | null;
}

/** One top-level block of a chapter, in render order. `path` is its structural anchor, born with the revision. */
export interface ChapterBlock {
  /** The block's Markdown, anchor markers included (it is a slice of the chapter's `markdown`). */
  markdown: string;
  path?: string;
  /** The block's role (prayer, reflection…), drawn with the theme's role style. */
  role?: BlockRole;
  /**
   * `false` when the block is shown but never spoken in the recording (a lesson's sources list). Read-along timing does
   * not cover it, and the product-standards sync check leaves it out of narrated coverage. Absent means narrated.
   */
  narrated?: false;
  /** Set when the block is a hold (a range not in this edition); its `path` is `hold.from`. */
  hold?: Hold;
}

/** Access to one piece of content for this viewer. One writer: the server's access service. The client derives nothing. */
export type AccessState = 'free' | 'preview' | 'locked';

export interface Access {
  state: AccessState;
  /** Audio preview: where the free share ends (the player cuts there; G3c). Null or absent: no cut. */
  freeUntilSeconds?: number | null;
  /** Audio preview: the fade before the cut, in seconds; it ends exactly at `freeUntilSeconds` (G3c). Null or absent: a hard cut. */
  fadeSeconds?: number | null;
  /** Audio preview: a short spot the player plays after the cut and before the offer (G3c). Null or absent: straight to the offer. */
  commercial?: Commercial | null;
  /** The offer that unlocks it (the server's offer block key), when there is one. */
  offerKey?: string | null;
  /** The server's own words for the state ("Part of the full app"), shown as given. */
  label?: string | null;
}

/** A spot played after an audio preview's cut (one-app G3c). The server chooses it; the player only plays it. */
export interface Commercial {
  /** Stable id of the spot (EC `script_key`); the player's "once per session" rule counts spots by session, not by id. */
  id: string;
  url: string;
  durationSeconds: number;
  /** Shown while it plays ("Clear Text Editions"). */
  label: string;
}

/** Words of the anchored block or verse, counted as read-along counts them (whitespace-separated, verse numbers excluded); `end` inclusive. */
export interface WordRange { start: number; end: number }

export interface AnnotationLink {
  label: string;
  /** A reader path on the current app or an absolute HTTPS source URL. */
  href: string;
}

/**
 * A note on the text (one-app G3b). Server-born id; points at an anchor and a word range. `quote` is display text only and is
 * never used to find the place. A locked note carries no body, audio or links.
 */
export interface Annotation {
  id: string;
  anchor: Anchor;
  words?: WordRange | null;
  /** The note's kind (`canon_status`, `key_concepts`…); the reader shows it as a caption. */
  category: string;
  title: string;
  /** Plain text, paragraphs separated by blank lines. Null when the viewer may not read it. */
  body: string | null;
  links?: AnnotationLink[];
  /** The note's narration, played through the player. Null when there is none or the viewer may not hear it. */
  audioUrl: string | null;
  quote?: string | null;
  access: Access;
}

/** Plays a note's audio through the player (`useAnnotationAudio()` from @libraryofages/player); the reader only calls it. */
export interface AnnotationAudio {
  play(annotation: Annotation): void;
  /** The note whose audio is loaded in the player, or null. */
  playingId: string | null;
}

/** What an edition is (one-app G3c): the text (a translation), a summary of the work, or two editions side by side. */
export type EditionKind = 'text' | 'summary' | 'parallel';

/** One edition of a work. A summary is an edition of the work, never a separate title. */
export interface Edition {
  /** Registry id (`ed_`), born with the edition and never renamed. */
  id: string;
  /** What the reader's edition list shows ("Brenton's English Septuagint (1851)", "The summarized version"). */
  label: string;
  kind: EditionKind;
  /** The current revision of its text (`BookDocument.revisionId` of the document the host loads for it), when known. */
  revisionId?: string | null;
  /** One line under the label in the edition list. */
  description?: string | null;
  /** Parallel only: the two editions shown side by side, primary first (ids of this work's editions). */
  parallelOf?: string[] | null;
}

/** A work (`bk_`) and its editions. The host loads the `BookDocument` of the chosen edition. */
export interface Work {
  /** Registry id (`bk_`). Catalogue scope lists these ids, never titles. */
  id: string;
  title: string;
  editions: Edition[];
  /** The edition a reader opens with. */
  defaultEditionId: string;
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

/**
 * A recording of a lesson or a daily item (one-app G3d), with the server's access verdict and, when published, its timing
 * (paths into the same document the reader shows). The player plays it as a `Track` (`contentTrack`).
 */
export interface ContentAudio {
  url: string;
  durationSeconds: number;
  access?: Access | null;
  timing?: import('./timing').Timing | null;
}

/** What a lesson block is (one-app G3d). `qa` is a question whose answer the reader reveals. */
export type LessonBlockKind = 'heading' | 'paragraph' | 'item' | 'qa';

/**
 * One block of a lesson, in reading order. `path` is born with the lesson ("L4.2": lesson 4, block 2) and is what the
 * reader, read-along and positions point at. `markdown` is inline Markdown only (emphasis); it never carries block syntax.
 */
export interface LessonBlock {
  path: string;
  kind: LessonBlockKind;
  markdown: string;
  /** heading: 1 (the lesson title) to 4. */
  level?: number | null;
  /** item: the list marker as the server wrote it ("1.", "•"). */
  marker?: string | null;
  role?: BlockRole | null;
  /** qa: the answer's paragraphs, each with its own path (the narration can reach each one). */
  answer?: Array<{ path: string; markdown: string }> | null;
}

/** A reading a lesson sets: a place in another work (an article of the Summa, a chapter of Enoch). */
export interface LessonReading {
  /** The block that lists it in the lesson. */
  path: string;
  title: string;
  /** The citation as the server writes it ("ST I, q. 50, a. 1"). */
  reference: string;
  /** Where it is: the work (`bk_`, null until the registry id is known) and the anchor path inside it ("I.50.1"). */
  target: { workId: string | null; path: string } | null;
}

/** A titled list at the end of a lesson (sources, readings). The label is the server's copy. */
export interface LessonList<T> { label: string; items: T[] }

/** One lesson of a course. Its access is the server's: a preview carries only the blocks the viewer may read. */
export interface Lesson {
  /** Born with the course and never renamed; the prefix of every path in the lesson ("L1"). */
  id: string;
  n: number;
  title: string;
  goal?: string | null;
  minutes?: number | null;
  access: Access;
  blocks: LessonBlock[];
  sources: LessonList<{ path: string; markdown: string }> | null;
  readings: LessonList<LessonReading> | null;
  audio: ContentAudio | null;
}

/** A course: lessons read in the paged reader, one lesson per chapter (one-app G3d). */
export interface CourseDocument {
  /** Registry id (`bk_`) or the server's course key until registry ids exist. */
  id: string;
  title: string;
  summary?: string | null;
  /** The revision every lesson path belongs to (`BookDocument.revisionId`). */
  revisionId?: string | null;
  access: Access;
  lessons: Lesson[];
}

/** A pointer to a readable document the host loads (a devotional, a lesson, a chapter, an article). */
export interface DocumentRef {
  kind: string;
  /** The document's id in its kind (`advent-03`, `course-aquinas-angels`, `bk_…`). */
  id: string;
  /** Where to open it, when not at the start. */
  path?: string | null;
  revisionId?: string | null;
}

/**
 * Today's item of a daily section (one-app G3d): the Aquinas devotional calendar, a daily Enoch reading. The server picks
 * the item for a date; the client only asks for its own calendar day (`dailyDateKey`) and shows what comes back.
 */
export interface DailyItem {
  /** The calendar day it is for, "YYYY-MM-DD". */
  date: string;
  /** The entry's stable key (`advent-03`): the same entry on another date keeps it. */
  key: string;
  title: string;
  /** The server's words for the day and the occasion ("Tuesday 1 December 2026", "Advent"). */
  dateLabel?: string | null;
  eyebrow?: string | null;
  occasion?: { key: string; label: string } | null;
  document: DocumentRef;
  audio: ContentAudio | null;
  /** The text it is drawn from, when it has one (a Summa article). */
  source?: { reference: string; target: { workId: string | null; path: string } | null } | null;
}

export type TrackSource =
  | { kind: 'url'; url: string; headers?: Record<string, string> }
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
  /**
   * The server's access verdict for this recording (G3c). `locked`: the player refuses it and asks for the offer.
   * `preview`: it plays up to `freeUntilSeconds`, fading over `fadeSeconds`, then the commercial (if any), then the offer.
   * Absent or `free`: no gate.
   */
  access?: Access | null;
  /**
   * Play only part of the recording (an extract inside a chapter's audio). The player starts at `startSeconds`, treats
   * `endSeconds` as the track's end (the same end path as a natural end), and shows position and duration relative to it.
   * Absent: the whole recording.
   */
  clip?: TrackClip | null;
  /** The title the player shows as-is ("Genesis · Summary"); when present the player never joins it with the playlist title. */
  displayTitle?: string;
}

/** Seconds into the recording, `startSeconds` < `endSeconds`. */
export interface TrackClip {
  startSeconds: number;
  endSeconds: number;
}

export interface Playlist {
  id: string;
  title: string;
  tracks: Track[];
  finishTrackIndex: number | null;
  /**
   * What the host needs to fetch this playlist again (JSON-safe, opaque to the player), e.g.
   * `{ kind: 'edition', workId, editionId }` or `{ kind: 'document', docKind, id }`, plus a tree `nodeId` when known.
   * The player keeps it in its "now playing" record so the host can rebuild the player after the app is restarted.
   */
  ref?: PlaylistRef;
}

/** A host's way back to a playlist (see `Playlist.ref`). Flat and JSON-safe. */
export type PlaylistRef = Record<string, string | number | boolean | null>;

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
  /**
   * Text without anchors: the first word on the page, counted from the start of the chapter. A whole percentage is many pages
   * in a long chapter; a word is the same place on any screen. Restored before pageIndex and offsetPct.
   */
  word?: number | null;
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
  /** The listener started this recording at a point they chose, without asking for the saved place. */
  begun?(playlistId: string): void;
}

export type ValidityVerdict =
  | { ok: true }
  | { ok: false; reason: 'expired' | 'lapsed' | 'locked' };

export interface ValidityPolicy {
  isPlayable(manifest: BundleManifest, now: Date): ValidityVerdict;
}

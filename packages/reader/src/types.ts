import type { ReactNode } from 'react';
import type { BookDocument, PositionStore, ProgressSync, ReadingPosition, Theme } from '@libraryofages/kit-core';
import type { PageHostComponent } from './host/types';

export interface ReaderSettings {
  theme: 'light' | 'sepia' | 'dark' | 'system';
  fontSize: number;
  fontFamily: 'serif' | 'sans' | 'system';
  lineSpacing: 1 | 2 | 3;
  margins: 1 | 2 | 3;
  align: 'left' | 'justify';
  /** 0.3–1; below 1 a dark overlay dims the page. */
  brightness: number;
  volumeKeysTurnPages: boolean;
}

/** Small string store the host provides (AsyncStorage, MMKV, localStorage, memory). */
export interface SettingsStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** The host supplies every colour; the kit ships none. */
export interface ReaderThemes {
  light: Theme;
  sepia: Theme;
  dark: Theme;
}

export interface ReaderLabels {
  back: string;
  contents: string;
  settings: string;
  backMatter: string;
  inChapter: string;
  ofBook: string;
  leftInChapter: string;
  leftInBook: string;
  about: string;
  lessThanAMinute: string;
  hourShort: string;
  hoursShort: string;
  minuteShort: string;
  minutesShort: string;
  chapter: string;
  page: string;
  backTo: string;
  furthestTitle: string;
  furthestBody: string;
  go: string;
  dismiss: string;
  theme: string;
  fontSize: string;
  font: string;
  spacing: string;
  margins: string;
  align: string;
  brightness: string;
  volumeKeys: string;
  /** Read-along: the button that resumes following after the reader turned away. */
  backToNarration: string;
  /** Structural anchors: the "Go to" picker (book › chapter › verse) and its steps. */
  goTo: string;
  book: string;
  verse: string;
  /** Annotations: the note sheet's buttons. */
  listen: string;
  listening: string;
  close: string;
  /** Editions (G3c): the chrome button and sheet title, and the caption for each kind of edition. */
  editions: string;
  editionKinds: Record<import('@libraryofages/kit-core').EditionKind, string>;
  /** Q&A reveal (G3d): the words on a covered answer in a lesson. */
  showAnswer: string;
}

export interface ReaderProps {
  /**
   * Shown on a website: Previous and Next beside the footer line, panels that a keyboard and a screen reader can use, a
   * named page, and a comfortable line length on a wide window. Default false: the phone's reader, unchanged.
   */
  browser?: boolean;
  /** Stable id the position and dismissal records are keyed by. */
  bookId: string;
  /** An explicit opening location, ahead of the saved reading position. */
  initialAnchor?: string | null;
  /**
   * Where `initialAnchor` came from. Absent: a link. A link does not become the saved place until the reader moves, and a
   * place the sync brings late does not pull them off it. `pick`: the reader chose it in the host's contents, so it is their
   * place. `edition`: carried over from another edition, so the nearest passage will do. `restored`: the host's own last
   * screen, which gives way to a place saved after `at` (another device).
   */
  initialAnchorFrom?: { from: 'pick' } | { from: 'edition' } | { from: 'restored'; at: number };
  document: BookDocument;
  themes: ReaderThemes;
  /** Where the reading place is kept. Required unless `progressSync` is given. */
  positionStore?: PositionStore;
  /**
   * Feature flag "progress sync" (OA-SYNC): when given, the place is kept by this shared sync (on the device first, then
   * the account server, last write wins) instead of `positionStore`, and unsent places are pushed when the app goes to
   * the background. Absent = off: the reader behaves exactly as before.
   */
  progressSync?: ProgressSync | null;
  /**
   * Save the place a book opens on, before the reader has moved. Default: only without `progressSync`. A synced place is
   * saved from the first move on, and a newer one that arrives late opens until then (RDR-1).
   */
  saveOnOpen?: boolean;
  settingsStore: SettingsStore;
  /** The furthest position known elsewhere (another device); prompts when ahead of here. */
  furthest?: ReadingPosition | null;
  title?: string;
  labels?: Partial<ReaderLabels>;
  onBack?(): void;
  onPositionError?(error:unknown):void;
  onPositionChange?(position: ReadingPosition): void;
  onChapterChange?(index: number): void;
  onChapterEnd?(index: number): void;
  onBookEnd?(): void;
  onSelection?(action: 'copy' | 'share' | 'define', text: string): void;
  /** The text-settings or contents sheet opened (true) or closed (false); called on transitions only, and with false on unmount if one was open. */
  onSheetChange?(open: boolean): void;
  renderNotice?(): ReactNode;
  /**
   * End-of-chapter action (host-filled, e.g. "Next: Genesis 7"): shown on the last page of each chapter except the
   * document's last, in a band kept free between the page and the footer, so it never covers text. Absent: no band.
   */
  renderChapterEnd?(chapterIndex: number): ReactNode;
  /**
   * End-of-document action (host-filled, e.g. "Continue to Exodus"): shown on the last page of the document's last
   * chapter, in the same band. Absent: no band (or the chapter-end action, if given).
   */
  renderDocumentEnd?(): ReactNode;
  /**
   * On a website (`browser`): what comes before this document (e.g. "Previous: Genesis 50"). The footer's Previous button
   * opens it from the first page. Absent or null: the button is off there.
   */
  beforeStart?: { label: string; open(): void } | null;
  /**
   * The host's time-left figure (e.g. "29 min left in Genesis"), shown as the footer's first mode instead of the reader's
   * own book estimate, so the reader and the player show one figure. Absent or null: the reader's own estimate.
   */
  timeLeftLabel?: string | null;
  /** On a website: something of the host's lies over the page (its menu, the full player), so nothing is asked there now. */
  covered?: boolean;
  renderLocked?(): ReactNode;
  /** Full-screen host views shown between this chapter's last page and the next chapter. */
  insertPages?(chapterIndex: number): ReactNode[];
  /** Test and host override of the page host (iframe on web, WebView on native by default). */
  hostComponent?: PageHostComponent;
  /** Areas the device covers (status bar, cutout, gesture bar), from the host's safe-area source. Default 0. */
  insets?: { top: number; bottom: number };
  /** The tap chrome was shown (true) or hidden (false): a host shows the status bar only with the chrome, as Kindle does. */
  onChromeChange?(visible: boolean): void;
  /**
   * The host drives the real screen brightness. When given, the brightness setting is passed here (on open and on
   * every change) instead of dimming the page with an overlay.
   */
  onBrightness?(level: number): void;
  /** Host actions shown in the tap chrome's top bar, before Contents (e.g. "Add to Library"). */
  topActions?: ReaderAction[];
  /**
   * Read-along: the word's page anchor (see `followAt`). The reader marks spoken words and keeps its place during silence.
   */
  follow?: import('./readAlong').FollowTarget | null;
  /** The reader turned a page, jumped or changed chapter themselves (a host suspends following on this). */
  onUserNavigate?(): void;
  /**
   * Read-along owned by the reader (kit feature, any app): give it the narration's timing and the player's clock and the
   * reader follows by itself. It marks the narrated word during its interval, turns the page when the
   * spoken text passes the page end, and changes chapter with the narration. A page turn, jump or chapter change of the
   * reader's own pauses following and shows "Back to narration"; that button, or pressing play, resumes it.
   * Only valid word cues whose anchors match this text drive following.
   * When given, it takes precedence over `follow`.
   */
  readAlong?: ReadAlongProp | null;
  /**
   * Structural anchors (kit feature, enabled by config): draw verse numbers where the text carries verse markers.
   * Default true; false hides the numbers and keeps the anchors (positions, go to, read-along still use them).
   */
  verseNumbers?: boolean;
  /**
   * Show the "Go to" picker (book › chapter › verse) in the tap chrome. Default: shown when the text has verse markers.
   */
  goTo?: boolean;
  /**
   * Annotations (kit feature, enabled by config): notes on the text, each at an anchor and word range of this document's
   * revision (`document.revisionId`). The reader draws a mark over the words; a tap on it opens the note sheet. A note for
   * another revision, an unknown anchor or a bad range is not drawn (reported through `onAnnotationsDropped`).
   * What a note shows follows its `access` as given: the reader derives nothing.
   */
  annotations?: import('@libraryofages/kit-core').Annotation[] | null;
  /** Plays a note's audio through the player (`useAnnotationAudio()` from @libraryofages/player). Absent: no Listen button. */
  annotationAudio?: import('@libraryofages/kit-core').AnnotationAudio | null;
  /** The host's offer view for a locked or preview note (the server's offer block for `offerKey`). */
  renderOffer?(offerKey: string | null, annotation: import('@libraryofages/kit-core').Annotation): ReactNode;
  /** A note sheet opened (from its mark, or `openAnnotation`). */
  onAnnotationOpen?(annotation: import('@libraryofages/kit-core').Annotation): void;
  /** Open a source from the note using the host's navigation. */
  onAnnotationLink?(href: string): void | Promise<void>;
  /** Notes that could not be placed, with the reason (for the host's log); called when the set changes. */
  onAnnotationsDropped?(dropped: import('@libraryofages/kit-core').AnnotationPlacement['dropped']): void;
  /**
   * Editions (kit feature, enabled by config; G3c): the work's editions (`Work.editions`: texts, summaries, parallel texts).
   * With two or more the chrome shows "Editions". Picking one calls `onEditionChange`; the host loads that edition's
   * document and passes it as `document` (with its `annotations`), and the reader keeps the place by anchor
   * (kit-core `correspondingAnchor`): the same path, else the enclosing one ("5:12" → summary section "5"), else the first
   * inside it. Reading never needs audio, so the reader has no "text only" mode: audio is the player's Listen.
   */
  editions?: import('@libraryofages/kit-core').Edition[] | null;
  /** The edition `document` is (marked in the list). */
  editionId?: string | null;
  /** The reader asked for another edition; `carry` is the place it will keep when that edition's document arrives. */
  onEditionChange?(editionId: string, carry: EditionCarry): void;
  /**
   * Q&A reveal (G3d): an answer in a lesson (blocks with the `question` / `answer` roles) was uncovered, by the reader's
   * tap (`user`) or because the narration reached it. The page keeps it uncovered until the chapter is reloaded.
   */
  onReveal?(path: string, user: boolean): void;
}

/** The place an edition switch keeps: the path being carried (null when the text has no anchors) and the chapter it was in. */
export interface EditionCarry {
  path: string | null; chapterIndex: number;
  /** The reader has not moved from the passage the host opened, so no saved place holds it: a host that remounts must pass it on. */
  unsaved?: boolean;
  /** With `unsaved`, when that opening was the host's restored screen: its `at`, to pass on with it. */
  restoredAt?: number;
}

export interface ReadAlongProp {
  /** When supplied, the shell owns detachment and the reconnect controls. */
  following?: boolean;
  /** The timing of the track the clock is measuring (kit-core `Timing`, e.g. from `parseTiming`). Null: nothing to follow. */
  timing: import('@libraryofages/kit-core').Timing | null;
  /** The player's clock (`usePlaybackClock()` from @libraryofages/player). Null: nothing is playing. */
  clock: import('@libraryofages/kit-core').PlaybackClock | null;
  /** Default true. The host's switch for the feature. */
  enabled?: boolean;
  /**
   * The path of each chapter's top-level blocks, in render order (`[chapterIndex][block]`). Default: paragraph keys of
   * the document: each block's structural path where the text carries anchors (`{#path}`, `{v:path}`; G3a), else the
   * paragraph keys of the Markdown source (`chapterBlockKeys`), which is what LOA's block cues carry.
   */
  blockPaths?: string[][];
}

export interface ReaderAction {
  key: string;
  label: string;
  onPress(): void;
  /** Drawn emphasised (e.g. the book is already in the library). */
  active?: boolean;
}

export interface ReaderHandle {
  /** Resume local read-along after the reader has browsed away from narration. */
  followNarration(): void;
  goToChapter(index: number, offsetPct?: number): void;
  /**
   * Turn to the page holding the block or verse at `path` ("1:26", "I.2.3.4"), changing chapter if it must. The page keeps
   * holding it through a relayout. Remembered for "Back to". False (nothing happens) when the text has no such anchor.
   */
  goToAnchor(path: string, options?: { fromRoute?: 'link' | 'pick' }): boolean;
  /** Whether the reader has moved since this book opened (turned, jumped, or listened). */
  hasMoved(): boolean;
  /** Jump by percent of the whole book. */
  goToPct(bookPct: number): void;
  toggleChrome(): void;
  /** Open the note sheet for annotation `id` (a host's notes list, a deep link). False when no such note is placed. */
  openAnnotation(id: string): boolean;
  closeAnnotation(): void;
  /**
   * Q&A reveal (G3d): uncover the answer at `path` on the page now shown (e.g. to restore what the reader had revealed).
   * False when the current chapter has no such block or the page is not ready.
   */
  revealAnswer(path: string): boolean;
  onVolumeKey(direction: 'up' | 'down'): void;
}

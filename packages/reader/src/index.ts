export const PACKAGE = { name: '@libraryofages/reader', version: '0.1.3' } as const;
export { Reader, furthestDismissedKey } from './Reader';
export type { EditionCarry, ReadAlongProp, ReaderProps, ReaderSettings, ReaderHandle, ReaderAction, ReaderThemes, ReaderLabels, SettingsStore } from './types';
export { useReaderSettings, DEFAULT_SETTINGS, SETTINGS_KEY, clampSettings } from './useReaderSettings';
export { useReadingSpeed, DEFAULT_WPM, WPM_KEY } from './useReadingSpeed';
export { usePosition } from './usePosition';
export { bookPercent, locate, wordOffsets, formatDuration } from './bookMath';
export { buildReaderDocument, themeVariables } from './document';
export type { HostMessage, HostCommand, PageMark } from './document';
export { ReaderDialog, useDialogFocus } from './chrome/browser';
export { AnnotationSheet } from './chrome/AnnotationSheet';
export { EditionSheet } from './chrome/EditionSheet';
export type { EditionSheetProps } from './chrome/EditionSheet';
export type { AnnotationSheetProps } from './chrome/AnnotationSheet';
export { renderChapterHtml, chapterBlockPaths } from './markdown';
export { PageHost } from './host';
export type { PageHostProps, PageHostHandle, PageHostComponent } from './host/types';
export { DEFAULT_LABELS } from './labels';
export { paragraphKey, chapterBlockKeys, documentBlockKeys, documentBlockPaths, resolveCues, followAt, matchRate } from './readAlong';
export type { AlignmentCue, ReadAlongToken, FollowTarget } from './readAlong';
export { useNarrationClock } from './useNarrationClock';

/** @deprecated EC fork (ScrollView). Use the paged `Reader`; removed in one-app G8. */
export { VerseReader } from './VerseReader';
export type { VerseReaderProps, NumberedVerse, ReaderSource } from './VerseReader';

export { tokenAt, sentenceRewind, passageNoteActive } from './bookSync';
export type { TimingToken, PassageNote } from './bookSync';
/** @deprecated EC fork (ScrollView). Use the paged `Reader`; removed in one-app G8. */
export { BookSyncReader } from './BookSyncReader';
export type { BookSyncReaderProps } from './BookSyncReader';

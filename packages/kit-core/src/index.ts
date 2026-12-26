export const PACKAGE = { name: '@libraryofages/kit-core', version: '0.1.4' } as const;

export * from './types';
export { formatBytes, formatClock, wordCount } from './format';
export { EmptyBookError, parseBook, preClean, splitChapters } from './parse-book';
export type { RawChapter } from './parse-book';
export { cleanV2, shownTitle, splitV2 } from './chapter-contract';
export type { ChapterContract, StructuredChapter } from './chapter-contract';
export { paragraphKey, parseAlignment, tokenAt, resolveCues, followAt, followKey, matchRate, readAlongTokens, READ_ALONG_MIN_MATCH } from './read-along';
export type { AlignmentCue, ReadAlongToken, FollowTarget, ChapterAlignment } from './read-along';
export { fromLoaAlignment, fromEcTimings, parseTiming, parseBoundWordTiming, timingAnchors, resolveTiming, timingMatchRate, timingTokens } from './timing';
export type { Timing, BlockTiming, WordTiming, BlockCue, WordToken, Anchor, PlaybackClock } from './timing';
export {
  defaultVerseLabel, isAnchorPath, verseMarker, blockAnchor, verseMarks, markdownAnchors, leadingPath, stripAnchors, hasAnchors,
  splitBlocks, chapterFromBlocks, chapterBlocks, documentHasAnchors, findAnchor, chapterVerses, bookToc, flattenToc,
  BLOCK_ROLES, isBlockRole, blockAttributes, roleMarker, holdMarker,
} from './anchors';
export type { VerseMark, BlockSource, AnchorHit, BlockAttributes } from './anchors';
export { ACCESS_STATES, parseAccess, parseAnnotation, placeAnnotations, chapterMarks } from './annotations';
export type { AnnotationDropReason, PlacedAnnotation, AnnotationPlacement, AnnotationMark } from './annotations';
export { EDITION_KINDS, isEditionKind, parseWork, defaultEdition, ancestorPaths, documentAnchors, correspondingAnchor, parallelDocument } from './editions';
export type { EditionDropReason, ParsedWork, AnchorMatch, CorrespondingAnchor, ParallelOptions } from './editions';
export { QUEUE_RULES, QUEUE_STUB_PREFIX, buildQueue, nextQueueItem, playableQueueItem, stubPlaylist } from './queue';
export type { QueueRule, QueueKind, QueueEntry, QueueWork, QueueItem } from './queue';
export { LESSON_BLOCK_KINDS, escapeInline, inlineMarkdown, inlineText, parseCourse, parseContentAudio, lessonRestPath, lessonChapter, courseBookDocument, contentTrack, coursePlaylist } from './courses';
export type { CourseDropReason, ParsedCourse } from './courses';
export { courseModuleId, courseActivity, courseProgress } from './course-progress';
export type { CourseActivity, CourseModuleActivity } from './course-progress';
export { isDateKey, dailyDateKey, parseDailyItem, dailyFor, dailyTrack } from './daily';
export { ENGINE_SOURCE } from './page-engine/engine-source';
export type { PageEngine, PageEngineOptions, TapZone } from '../page-engine/engine';
export { LINK_RECOVERY_POLICY, LinkRecovery, resumePlace, renewedRecording, isAccessRefusal } from './link-recovery';
export type { LinkRecoveryPolicy, RecoveryDecision, RecordingIdentity } from './link-recovery';
export { ProgressSync, httpProgressTransport, parseSyncRecord, parseSyncValue, isSyncKey, SYNC_KINDS } from './progress-sync';
export type {
  SyncKind, SyncRecord, SyncValues, SyncRejection, LibraryEntry, ProgressSyncTransport, SyncKeyValue, ProgressSyncOptions, SyncResult,
  HttpProgressTransportOptions,
} from './progress-sync';
export {
  TREE_NODE_KINDS, TREE_LEAF_KINDS, ContentTreeError, parseContentTree, parseTreeNodeAnswer, withLoadedNode, isLeafKind, isUnloaded,
  indexTree, findNode, pathTo, isSkipped, isGreyed, nextPlayable, previousPlayable, firstPlayable, timeLeft,
} from './tree';
export type {
  ContentTreeAnswer, TreeNode, TreeNodeKind, TreeNodeTarget, TreeFlags, TreeListenState, TreeSwitch, SwitchState, TreePosition,
  SequenceStep, SequenceOptions, TimeLeft, TreeIndex,
} from './tree';

export { isProviderReturn, providerBrowserUrl, providerProof, providerReturnUrl, readProviderReturn } from './provider-return';

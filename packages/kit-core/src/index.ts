export const PACKAGE = { name: '@libraryofages/kit-core', version: '0.0.5' } as const;

export * from './types';
export { formatBytes, formatClock, wordCount } from './format';
export { EmptyBookError, parseBook, preClean, splitChapters } from './parse-book';
export type { RawChapter } from './parse-book';
export { cleanV2, splitV2 } from './chapter-contract';
export type { ChapterContract, StructuredChapter } from './chapter-contract';
export { ENGINE_SOURCE } from './page-engine/engine-source';
export type { PageEngine, PageEngineOptions, TapZone } from '../page-engine/engine';

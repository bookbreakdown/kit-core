import type { ReactNode } from 'react';
import type { BundleManifest, Theme, TrackSource, ValidityPolicy } from '@libraryofages/kit-core';
import type { Connectivity } from './connectivity/Connectivity';
import type { BundleStorage } from './storage/BundleStorage';

export type DownloadKind = 'text' | 'audio';

export type DownloadItemState =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'ready'
  | 'update-available'
  | 'locked'
  | 'failed';

export interface DownloadFile {
  key: string;
  url: string;
  bytes: number;
  sha256: string | null;
  done: boolean;
  label: string;
}

/** The persisted record for one download (a book's text, or one voice of its audiobook). */
export interface DownloadRecord {
  key: string;
  id: string;
  title: string;
  kind: DownloadKind;
  voice: string | null;
  files: DownloadFile[];
  /** Last verified copy remains readable while a replacement is staged or failed. */
  previous?: { files: DownloadFile[]; manifest: BundleManifest; manifestHash: string };
  /** Previous verified edition retained until the host accepts its position transition. */
  retained?: { files: DownloadFile[]; manifest: BundleManifest; manifestHash: string };
  state: DownloadItemState;
  error: string | null;
  lockedReason: 'expired' | 'lapsed' | 'locked' | null;
  gated: boolean;
  validUntil: string | null;
  manifestHash: string;
  manifest: BundleManifest;
  createdAt: string;
  /** True while the user has asked it to wait (cancel/pause); the queue skips it. */
  held: boolean;
  /** Record schema (absent = 1, URL-keyed). Upgraded on load; see RECORD_SCHEMA. */
  schema?: number;
}

export interface DownloadItem {
  playlistFingerprint?: string;
  key: string;
  id: string;
  title: string;
  kind: DownloadKind;
  voice: string | null;
  state: DownloadItemState;
  byteSize: number;
  downloadedBytes: number;
  /** 0–1 */
  progress: number;
  error: string | null;
  lockedReason: DownloadRecord['lockedReason'];
  waitingForWifi: boolean;
  validUntil: string | null;
  hasVerifiedCopy: boolean;
  fileCount: number;
  doneCount: number;
}

export interface DownloadsSettings {
  wifiOnly: boolean;
  autoDownloadNext: boolean;
}

export interface DownloadsProviderProps {
  validityPolicy: ValidityPolicy;
  /** `kind` says what is about to be downloaded, so a host can set `gated` for the text and the audio of one book differently. */
  fetchManifest(id: string, kind: DownloadKind): Promise<BundleManifest>;
  theme: Theme;
  /** Defaults to the platform storage (IndexedDB on web, files on Android). */
  storage?: BundleStorage;
  connectivity?: Connectivity;
  /** Max transfers in flight across items (default 2). */
  concurrency?: number;
  now?(): Date;
  /**
   * Headers for one file's request (one-app G5): a host whose files are served by an API that needs them (the content
   * API's `X-App` and the session) returns them here. Absent: files are fetched exactly as before, with no headers.
   */
  requestHeaders?(url: string): Promise<Record<string, string> | null> | Record<string, string> | null;
  children: ReactNode;
}

export interface DownloadsApi {
  downloadText(id: string): Promise<void>;
  /** Stage and verify a fresh manifest before replacing the usable copy. */
  update(key: string): Promise<void>;
  restorePrevious(key: string): Promise<void>;
  acceptUpdate(key: string): Promise<void>;
  manifestFor(id: string, contentRevision?: string | null): BundleManifest | null;
  downloadAudio(id: string, voice: string): Promise<void>;
  pause(key: string): Promise<void>;
  resume(key: string): Promise<void>;
  cancel(key: string): Promise<void>;
  retry(key: string): Promise<void>;
  remove(key: string): Promise<void>;
  deleteAll(kind?: DownloadKind): Promise<void>;
  /**
   * The local copy of a streamed source. Pass the recording's identity (`sha256`, `byteSize` from the manifest or track)
   * so a rotated or re-signed link still finds the downloaded bytes; without it the stored link is matched.
   */
  resolveLocal(source: TrackSource, recording?: { sha256?: string | null; byteSize?: number | null }): Promise<TrackSource>;
  /** A completed local chapter by immutable book/voice/chapter identity, regardless of rotated URLs. */
  resolveAudioSource(id: string, voice: string, chapterNumber: number): Promise<TrackSource | null>;
  readText(id: string, contentRevision?: string | null): Promise<string | null>;
  refreshValidity(): Promise<void>;
  /** Renew resource authorization only when the server still describes exactly these bytes. */
  revalidate(key: string): Promise<boolean>;
  checkForUpdates(key: string): Promise<boolean>;
  /** The host renewed (or a journey rewrote) a gated item's offline window; validity is re-evaluated at once. */
  setOfflineValidUntil(key: string, iso: string | null): Promise<void>;
  setSettings(patch: Partial<DownloadsSettings>): Promise<void>;
  items(): DownloadItem[];
  totals(): { bytes: number; free: number | null };
}

export interface DownloadsContextValue extends DownloadsApi {
  list: DownloadItem[];
  settings: DownloadsSettings;
  ready: boolean;
  usedBytes: number;
  freeBytes: number | null;
  connection: { online: boolean; type: string };
}

export const textKey = (id: string) => `text:${id}`;
export const audioKey = (id: string, voice: string) => `audio:${id}:${voice}`;
export const fileKey = (recordKey: string, name: string) => `${recordKey}:${name}`;

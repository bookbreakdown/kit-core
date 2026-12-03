import { createContext, useContext } from 'react';
import type { Theme } from '@libraryofages/kit-core';
import type { KvLike } from '@libraryofages/auth';
import type { ReaderThemes, SettingsStore } from '@libraryofages/reader';
import type { PositionStore, ProgressSync } from '@libraryofages/kit-core';
import type { PageHostComponent } from '@libraryofages/reader';
import type { VerticalConfig } from './config';
import type { ContentClient, OfferBlock, Offers } from './content';
import type { BrowseVisit, Route } from './route';
import type { ConsumerConfig } from './consumer';

export interface ShellContextValue {
  config: VerticalConfig;
  themes: ReaderThemes;
  /** The shell's own chrome theme (light or dark, following the device). */
  theme: Theme;
  content: ContentClient;
  route: Route;
  browseVisit?: BrowseVisit;
  consumer?: ConsumerConfig;
  sharedBrowserReader: boolean;
  consumerArtwork?: string;
  navigate(route: Route, opts?: { replace?: boolean }): void;
  back(): boolean;
  kv: KvLike;
  settingsStore: SettingsStore;
  positionStore: PositionStore;
  /** The shared progress sync when it is on for this signed-in session (feature + the server's module), else null. */
  progressSync: ProgressSync | null;
  /** Remember the offer blocks an answer carried; `showOffer(key)` shows one. */
  rememberOffers(offers: Offers): void;
  showOffer(key: string | null, reason?: string): void;
  offerFor(key: string | null): OfferBlock | null;
  /** The host's purchase step for an offer (only when the vertical sells something). */
  purchase: ((offer: OfferBlock) => void) | null;
  hostComponent?: PageHostComponent;
  insets: { top: number; bottom: number };
}

export const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const v = useContext(ShellContext);
  if (!v) throw new Error('useShell() outside <ShellApp>.');
  return v;
}

import { createContext, useContext } from 'react';
import type { Theme } from '@libraryofages/kit-core';
import type { KvLike } from '@libraryofages/auth';
import type { ReaderThemes, SettingsStore } from '@libraryofages/reader';
import type { PositionStore, ProgressSync } from '@libraryofages/kit-core';
import type { PageHostComponent } from '@libraryofages/reader';
import type { StoreBilling } from './useStoreBilling';
import type { ShellTab, VerticalConfig } from './config';
import type { ContentClient, OfferBlock, Offers } from './content';
import type { BrowseVisit, Route } from './route';
import type { ConsumerConfig } from './consumer';
import type { UnlockIntent, WebReader } from './webReader';

export interface ShellContextValue {
  config: VerticalConfig;
  themes: ReaderThemes;
  /** The branded browser theme, or the device theme on other hosts. */
  theme: Theme;
  content: ContentClient;
  route: Route;
  browseVisit?: BrowseVisit;
  consumer?: ConsumerConfig;
  consumerShowUpgrade?: boolean;
  /** The website serves some or all reading pages with its older reader: links to them load the page. */
  sharedBrowserReader: boolean;
  /** A website whose books, articles and player are this shell's own reader (`ShellHost.webReader`). */
  webReader?: WebReader;
  /** False on such a website while the account's own reading places are still on their way: a book without a place waits. */
  accountPlaces: boolean;
  hostPlatform: 'web' | 'android' | 'ios';
  tabs: ShellTab[];
  consumerArtwork?: string;
  /** `still`: the page only reported its place again (a layout, a late sync); the reader did not go anywhere. */
  navigate(route: Route, opts?: { replace?: boolean; still?: boolean }): void;
  back(): boolean;
  kv: KvLike;
  settingsStore: SettingsStore;
  positionStore: PositionStore;
  /** The shared progress sync when it is on for this signed-in session (feature + the server's module), else null. */
  progressSync: ProgressSync | null;
  /** The server keeps places and books for accounts of this app (known once its settings answered). */
  accountSync: boolean;
  /** Course modules and their reading places are available to a guest on this device too. */
  courseProgress?: ProgressSync | null;
  /** Remember the offer blocks an answer carried; `showOffer(key)` shows one. */
  rememberOffers(offers: Offers): void;
  /**
   * `reason`: a person asked for it just now. A website with its own unlock page then opens that page; without one (the
   * recording reached a locked chapter) the offer waits in its sheet.
   */
  showOffer(key: string | null, reason?: UnlockIntent): void;
  /** The reading page on screen shows its offer instead of a text: the strip below has nothing to play for it. */
  offerPage: boolean;
  setOfferPage(shown: boolean): void;
  /** Close the offer sheet (after a purchase, when the remembered Listen spot starts playing; Chunk 9c). */
  closeOffer?(): void;
  offerFor(key: string | null): OfferBlock | null;
  /** The host's purchase step for an offer (only when the vertical sells something). */
  purchase: ((offer: OfferBlock, reason?: UnlockIntent) => void) | null;
  billing: StoreBilling | null;
  hostComponent?: PageHostComponent;
  insets: { top: number; bottom: number };
}

export const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const v = useContext(ShellContext);
  if (!v) throw new Error('useShell() outside <ShellApp>.');
  return v;
}

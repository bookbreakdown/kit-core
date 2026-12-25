export const PACKAGE = { name: '@libraryofages/shell', version: '0.1.4' } as const;
export {
  parseVerticalConfig, verticalFromFiles, readerThemes, authConfig, sells, VerticalConfigError,
  VERTICAL_KEY, SHELL_TABS, HOME_SECTIONS, FEATURES,
} from './config';
export type { VerticalConfig, VerticalIdentity, VerticalTheme, ShellTab, HomeSection, Feature } from './config';
export { createContentClient, ContentError, downloadId } from './content';
export type { ContentClient, Catalogue, CatalogueEntry, CatalogueGroup, CatalogueSection, OfferBlock, Offers, WorkAnswer, WorkUnit, DocumentAnswer, AnnotationsAnswer, AudioAnswer, RequestFn } from './content';
export { parseRoute, routePath, browserHistory, memoryHistory, useShellRoute } from './route';
export type { Route, RouteHistory } from './route';
export { ShellApp } from './ShellApp';
export { isDeepLink, nowPlayingStorageKey, routeStorageKey, restoresPlace } from './placeRestore';
export type { ShellHost } from './ShellApp';
export { currentReaderAddress } from './webReader';
export type { UnlockIntent, WebReader } from './webReader';
export { useShell } from './context';
export type { ShellContextValue } from './context';
export { OfferCard } from './Offer';
export { checkAgreedConfiguration, CAPABILITIES, SCOPES, AGREED, type AgreedRow, type CapabilityKind } from './standards';
export type { NativeStore } from './storeBilling';
export { TreeNavigator } from './navigator/TreeNavigator';
export type { TreeNavigatorProps, TreeNavigatorSwitch } from './navigator/TreeNavigator';
export { NavigatorProvider, NavigatorOverlay, useNavigator } from './navigator/NavigatorProvider';
export type { NavigatorState } from './navigator/NavigatorProvider';
export { NavigatorSwitchesProvider, useNavigatorSwitches, switchStorageKey } from './navigator/switches';
export type { NavigatorSwitches } from './navigator/switches';
export { routeForNode, nodeForRoute, nodeForPlayback } from './navigator/routes';
export { parseNavigatorConfig, NAVIGATOR_HOME_SECTIONS } from './consumer';
export type { NavigatorConfig, NavigatorSwitchConfig, NavigatorHomeSection } from './consumer';
export { ListenButton, ListenDock, ListenResumeProvider, useListenAction, useListenPlayback, listenFromAccess, lessonListen, lessonLengthLabel } from './listen/ListenButton';
export type { ListenTarget, ListenInfo, ListenOutcome, ListenButtonProps } from './listen/ListenButton';
export { setDeviceTimeZoneProvider } from './aquinas/timeZone';

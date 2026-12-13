import { useCallback, type ComponentType } from 'react';
import { ListenButton, useListenPlayback, type ListenInfo, type ListenTarget } from '../listen/ListenButton';

/**
 * What a Home row's Listen control starts (Chunk 10). Since Chunk 9c the control is the shared `ListenButton`
 * (`listen/ListenButton.tsx`, which carries the listen state and the paywall entry); `NavigatorHome`'s `Listen` prop
 * still takes any component of this shape.
 */
export type HomeListenTarget = ListenTarget;

export interface HomeListenProps {
  target: HomeListenTarget;
  /** The visible label (default "Listen"). */
  label?: string;
  /** Spoken label (default: the visible label). */
  accessibilityLabel?: string;
  tone?: 'hero' | 'card';
  testID: string;
  /** The state Home derived where the API sends no `listen` (the devotional, Daily Learning). */
  info?: ListenInfo;
}
export type HomeListenComponent = ComponentType<HomeListenProps>;

/** Starts a Home target and opens it (the shared Listen rules); resolves to whether something happened. */
export function useHomePlayback() {
  const { listen } = useListenPlayback();
  return {
    listen: useCallback(async (target: HomeListenTarget) => (await listen(target, { follow: true })).kind !== 'failed', [listen]),
  };
}

/** The Home Listen control: the shared `ListenButton`. */
export const HomeListenButton: HomeListenComponent = ListenButton;

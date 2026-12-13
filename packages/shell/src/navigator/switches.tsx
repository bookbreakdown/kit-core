import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KvLike } from '@libraryofages/auth';
import type { SwitchState, TreeSwitch } from '@libraryofages/kit-core';
import type { NavigatorSwitchConfig } from '../consumer';

/**
 * The navigator's switches, stored per app on the device (spec "Identity and state"). One writer each: the switch control
 * (`setSwitch`). The summaries switch keeps the existing key and meaning (`${appKey}:listening:skip-summaries` = '1' when
 * summaries are skipped); the extended-canon switch is `${appKey}:listening:extended-only`. Any other switch id is kept
 * under `${appKey}:listening:switch:<id>`. A key never written reads as the switch's configured default.
 */
export function switchStorageKey(appKey: string, id: string): string {
  if (id === 'summaries') return `${appKey}:listening:skip-summaries`;
  if (id === 'extended') return `${appKey}:listening:extended-only`;
  return `${appKey}:listening:switch:${id}`;
}

export interface NavigatorSwitches {
  /** True once the stored values are read (until then `state` holds the defaults). */
  loaded: boolean;
  /** The configured switches, in menu order (each is a kit-core `TreeSwitch` plus label and default). */
  switches: NavigatorSwitchConfig[];
  /** The same switches as kit-core takes them (`nextPlayable`, `isGreyed`, …). */
  treeSwitches: TreeSwitch[];
  /** Switch id → on. */
  state: SwitchState;
  /** The one writer: the menu's switch control (and the Home card or player label that turns a switch on or off). */
  setSwitch(id: string, on: boolean): Promise<void>;
  error: string | null;
}

const SwitchesContext = createContext<NavigatorSwitches | null>(null);

/** The navigator switches when the app has a navigator block, else null. Chunk 9 reads the same store. */
export function useNavigatorSwitches(): NavigatorSwitches | null {
  return useContext(SwitchesContext);
}

export function NavigatorSwitchesProvider({ appKey, kv, switches, children }: {
  appKey: string; kv: KvLike; switches: NavigatorSwitchConfig[]; children: ReactNode;
}) {
  const defaults = useMemo(() => Object.fromEntries(switches.map((s) => [s.id, s.default])) as SwitchState, [switches]);
  const [state, setState] = useState<SwitchState>(defaults);
  const [loaded, setLoaded] = useState(switches.length === 0);
  const [error, setError] = useState<string | null>(null);
  const written = useRef(new Set<string>());

  useEffect(() => {
    let live = true;
    written.current = new Set();
    setState(defaults);
    if (!switches.length) { setLoaded(true); return; }
    setLoaded(false);
    void Promise.all(switches.map((s) => kv.get(switchStorageKey(appKey, s.id)))).then((values) => {
      if (!live) return;
      setState((now) => {
        const next = { ...now };
        switches.forEach((s, i) => {
          // A tap that landed before the read wins over the stored value.
          if (written.current.has(s.id)) return;
          const v = values[i];
          next[s.id] = v === '1' ? true : v === '0' ? false : s.default;
        });
        return next;
      });
      setLoaded(true);
    }).catch(() => {
      if (!live) return;
      setError('Could not load your menu switches.');
      setLoaded(true);
    });
    return () => { live = false; };
  }, [appKey, kv, switches, defaults]);

  const setSwitch = useCallback(async (id: string, on: boolean) => {
    if (!switches.some((s) => s.id === id)) return;
    written.current.add(id);
    setError(null);
    setState((now) => ({ ...now, [id]: on }));
    try {
      await kv.set(switchStorageKey(appKey, id), on ? '1' : '0');
    } catch {
      setError('Could not save the switch. Try again.');
    }
  }, [appKey, kv, switches]);

  const treeSwitches = useMemo<TreeSwitch[]>(() => switches.map((s) => ({
    id: s.id, skipsFlag: s.skipsFlag, ...(s.includesFlag ? { includesFlag: s.includesFlag } : {}),
  })), [switches]);
  const value = useMemo<NavigatorSwitches>(() => ({ loaded, switches, treeSwitches, state, setSwitch, error }),
    [loaded, switches, treeSwitches, state, setSwitch, error]);
  return <SwitchesContext.Provider value={value}>{children}</SwitchesContext.Provider>;
}

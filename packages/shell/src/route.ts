import { useCallback, useEffect, useRef, useState } from 'react';
import { isDateKey, isAnchorPath, type DocumentRef } from '@libraryofages/kit-core';
import { SHELL_TABS, type ShellTab } from './config';
import { COLLECTION_ID, DOCUMENT_ID, isNativeDocumentKind, UNIT_PATH, type NativeDocumentKind } from './content';

/**
 * One-app G5: every shell view has a URL, and every URL survives a hard refresh (deep linking). The route is the one
 * source of the view: the tab, the open work, the open edition and the place (`?at=1:26`). On the web it lives in the
 * address bar (history API: Back works, a pasted link lands in the same place); on a phone it is an in-memory stack
 * fed by the app's links (`<scheme>://read/bk_…/ed_…?at=1:26`).
 */
export type DocumentRoute = { name: 'document'; kind: NativeDocumentKind; id: string; at: string | null; arrival?: Arrival };

/**
 * How a reader route came about, when it is not a plain link: the reader picked the item in one of the shell's menus (their
 * place now), switched edition on a place they have not moved from, or the shell put back its last screen (`at`: when the
 * reader came to it). It lasts for that one navigation and is never in the path, so a shared or refreshed URL is a link.
 */
export type Arrival = { from: 'pick' } | { from: 'edition' } | { from: 'restored'; at: number };

export type Route =
  | { name: 'tab'; tab: ShellTab; day?: string; part?: 'learning' | 'devotional'; archive?: 'learning' | 'devotional'; find?: string; section?: string }
  | { name: 'collection'; groupId: string }
  | { name: 'course'; courseId: string }
  | { name: 'work'; workId: string; unit?: string; find?: string }
  | { name: 'read'; workId: string; editionId: string; at: string | null; unit?: string; arrival?: Arrival }
  | DocumentRoute
  | { name: 'magicLink'; token: string }
  | { name: 'setupPassword'; token: string; email: string | null };

const ID = /^[a-z]{2}_[A-Za-z0-9._:-]{1,120}$/;
const PATH = /^[A-Za-z0-9.:_-]{1,64}$/;
const TOKEN = /^[A-Za-z0-9._~-]{8,256}$/;

export function documentRoute(ref: DocumentRef, at = ref.path): DocumentRoute | null {
  return isNativeDocumentKind(ref.kind) && DOCUMENT_ID.test(ref.id)
    ? { name: 'document', kind: ref.kind, id: ref.id, at: isAnchorPath(at) ? at : null }
    : null;
}

/** A path (with an optional query) → a route, or null when it is not one of the shell's (the host shows the first tab). */
export function parseRoute(url: string, tabs: readonly ShellTab[]): Route | null {
  // A web URL drops its origin; an app link (`<scheme>://read/…`) drops only its scheme: what follows is the path.
  const local = /^https?:\/\//i.test(url) ? url.replace(/^https?:\/\/[^/]*/i, '') : url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '/');
  const [rawPath, rawQuery = ''] = local.split('?');
  const parts = rawPath.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return ''; } });
  const q = new URLSearchParams(rawQuery);
  const rawFind = q.get('q')?.slice(0, 120);
  const find = rawFind ? { find: rawFind } : {};
  const rawSection = q.get('section');
  const libraryFilters = { ...find, ...(rawSection && COLLECTION_ID.test(rawSection) ? { section: rawSection } : {}) };
  if (parts.length === 0) return tabs[0] ? { name: 'tab', tab: tabs[0], ...(tabs[0] === 'library' ? libraryFilters : {}) } : null;
  const [head, a, b] = parts;
  const rawUnit = q.get('unit');
  const unit = rawUnit && UNIT_PATH.test(rawUnit) ? { unit: rawUnit } : {};
  if (parts.length === 1 && head === 'daily' && tabs.includes('daily')) {
    const day = q.get('day') ?? q.get('date');
    const part = q.get('part');
    const archive = q.get('archive');
    if (part === 'learning' || part === 'devotional') return { name: 'tab', tab: 'daily', part, ...(isDateKey(day) ? { day } : {}) };
    if (isDateKey(day)) return { name: 'tab', tab: 'daily', day };
    if (archive === 'learning' || archive === 'devotional') return { name: 'tab', tab: 'daily', archive };
  }
  if (parts.length === 1 && (SHELL_TABS as readonly string[]).includes(head) && tabs.includes(head as ShellTab)) return { name: 'tab', tab: head as ShellTab, ...(head === 'library' ? libraryFilters : {}) };
  if (head === 'collections' && parts.length === 2 && COLLECTION_ID.test(a)) return { name: 'collection', groupId: a };
  if (head === 'courses' && parts.length === 2 && PATH.test(a)) return { name: 'course', courseId: a };
  if (head === 'works' && parts.length === 2 && ID.test(a)) return { name: 'work', workId: a, ...unit, ...find };
  if (head === 'read' && parts.length === 3 && ID.test(a) && ID.test(b)) {
    const at = q.get('at');
    return { name: 'read', workId: a, editionId: b, at: at && PATH.test(at) ? at : null, ...unit };
  }
  if (head === 'read-document' && parts.length === 3) return documentRoute({ kind: a, id: b }, q.get('at'));
  if (head === 'auth' && a === 'magic-link' && parts.length === 3 && TOKEN.test(b)) return { name: 'magicLink', token: b };
  if (head === 'auth' && a === 'setup-password' && parts.length === 3 && TOKEN.test(b)) return { name: 'setupPassword', token: b, email: q.get('email') };
  return null;
}

export function routePath(route: Route): string {
  switch (route.name) {
    case 'tab': {
      if (route.tab === 'daily' && (route.day || route.part)) {
        const query = new URLSearchParams();
        if (route.day) query.set('day', route.day);
        if (route.part) query.set('part', route.part);
        return '/daily?' + query;
      }
      if (route.tab === 'daily' && route.archive) return '/daily?archive=' + route.archive;
      if (route.tab !== 'library') return `/${route.tab}`;
      const filters = [
        route.find ? `q=${encodeURIComponent(route.find)}` : null,
        route.section ? `section=${encodeURIComponent(route.section)}` : null,
      ].filter(Boolean).join('&');
      return `/library${filters ? `?${filters}` : ''}`;
    }
    case 'collection': return `/collections/${encodeURIComponent(route.groupId)}`;
    case 'course': return `/courses/${encodeURIComponent(route.courseId)}`;
    case 'work': {
      const query = new URLSearchParams();
      if (route.unit) query.set('unit', route.unit);
      if (route.find) query.set('q', route.find);
      return `/works/${encodeURIComponent(route.workId)}${query.size ? `?${query}` : ''}`;
    }
    case 'read': {
      const query = new URLSearchParams();
      if (route.at) query.set('at', route.at);
      if (route.unit) query.set('unit', route.unit);
      return `/read/${encodeURIComponent(route.workId)}/${encodeURIComponent(route.editionId)}${query.size ? `?${query}` : ''}`;
    }
    case 'document': return `/read-document/${route.kind}/${encodeURIComponent(route.id)}${route.at ? `?at=${encodeURIComponent(route.at)}` : ''}`;
    case 'magicLink': return `/auth/magic-link/${encodeURIComponent(route.token)}`;
    case 'setupPassword': return `/auth/setup-password/${encodeURIComponent(route.token)}${route.email ? `?email=${encodeURIComponent(route.email)}` : ''}`;
  }
}

export interface BrowseVisit {
  id: string;
  position(): number;
  save(position: number): void;
}

/** Where the shell keeps its route: the browser history on the web, memory on a phone (the host feeds deep links in). */
export interface RouteHistory {
  current(): string;
  push(path: string): void;
  replace(path: string): void;
  back(): boolean;
  subscribe(listener: () => void): () => void;
  browseVisit?(): BrowseVisit | undefined;
}

const VISIT_KEY = 'loaShellBrowseVisit';
/** How many of the app's own screens are behind this history entry. */
const DEPTH_KEY = 'loaShellDepth';
const createVisitId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** `ownBack`: Back goes only to a screen of this app, so a book opened from a link elsewhere goes up to its book page instead. */
export function browserHistory({ ownBack = false }: { ownBack?: boolean } = {}): RouteHistory {
  const listeners = new Set<() => void>();
  const visits = new Map<string, BrowseVisit>();
  const initVisit = () => {
    if (!window.history.state?.[VISIT_KEY]) {
      window.history.replaceState({ ...window.history.state, [VISIT_KEY]: createVisitId() }, '');
    }
  };
  const depth = (): number => window.history.state?.[DEPTH_KEY] ?? 0;
  const entry = (behind: number) => ({ [VISIT_KEY]: createVisitId(), ...(ownBack ? { [DEPTH_KEY]: behind } : {}) });
  const emit = () => { initVisit(); listeners.forEach((l) => l()); };
  const current = () => `${window.location.pathname}${window.location.search}`;
  if (typeof window !== 'undefined') {
    initVisit();
    window.addEventListener('popstate', emit);
  }
  return {
    current,
    push: (p) => { if (p !== current()) { window.history.pushState(entry(depth() + 1), '', p); emit(); } },
    replace: (p) => { if (p !== current()) { window.history.replaceState(entry(depth()), '', p); emit(); } },
    back: () => { if (ownBack ? depth() > 0 : window.history.length > 1) { window.history.back(); return true; } return false; },
    subscribe: (l) => { listeners.add(l); return () => listeners.delete(l); },
    browseVisit: () => {
      const id: string | undefined = window.history.state?.[VISIT_KEY];
      if (!id) return;
      const existing = visits.get(id);
      if (existing) return existing;
      const key = `${VISIT_KEY}:${id}`;
      let remembered: number | undefined;
      const visit: BrowseVisit = {
        id,
        position: () => {
          if (remembered !== undefined) return remembered;
          try {
            const value = Number(window.sessionStorage.getItem(key));
            return Number.isFinite(value) && value > 0 ? value : 0;
          } catch { return 0; }
        },
        save: (position) => {
          if (position === remembered) return;
          remembered = position;
          try { window.sessionStorage.setItem(key, String(position)); } catch { /* Keep in-memory history when storage is unavailable. */ }
        },
      };
      visits.set(id, visit);
      return visit;
    },
  };
}

export function memoryHistory(initial = '/'): RouteHistory & { stack(): string[] } {
  const stack = [initial];
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    current: () => stack[stack.length - 1],
    push: (p) => { if (p !== stack[stack.length - 1]) { stack.push(p); emit(); } },
    replace: (p) => { stack[stack.length - 1] = p; emit(); },
    back: () => { if (stack.length > 1) { stack.pop(); emit(); return true; } return false; },
    subscribe: (l) => { listeners.add(l); return () => listeners.delete(l); },
    stack: () => [...stack],
  };
}

/** The shell's route from its history. An unknown path is replaced by the first tab (never a blank screen). */
export function useShellRoute(history: RouteHistory, tabs: readonly ShellTab[]) {
  const read = useCallback(() => parseRoute(history.current(), tabs), [history, tabs]);
  const [route, setRoute] = useState<Route>(() => read() ?? { name: 'tab', tab: tabs[0] });
  const tabsRef = useRef(tabs); tabsRef.current = tabs;
  const arriving = useRef<{ path: string; arrival: Arrival } | null>(null);
  const still = useRef(false);
  const isStill = useCallback(() => still.current, []);
  const expectArrival = useCallback((path: string, arrival: Arrival) => { arriving.current = { path, arrival }; }, []);
  useEffect(() => {
    const sync = () => {
      const next = read();
      const arrival = arriving.current?.path === history.current() ? arriving.current.arrival : null;
      arriving.current = null;
      if (next) setRoute(arrival && (next.name === 'read' || next.name === 'document') ? { ...next, arrival } : next);
      else history.replace(routePath({ name: 'tab', tab: tabsRef.current[0] }));
    };
    sync();
    return history.subscribe(sync);
  }, [history, read]);
  const navigate = useCallback((next: Route, opts: { replace?: boolean; still?: boolean } = {}) => {
    const p = routePath(next);
    const arrival = next.name === 'read' || next.name === 'document' ? next.arrival : undefined;
    arriving.current = arrival ? { path: p, arrival } : null;
    still.current = !!opts.still;
    if (opts.replace) history.replace(p); else history.push(p);
    still.current = false;
    if (arriving.current) { arriving.current = null; setRoute(next); } // already on this path: the history says nothing
  }, [history]);
  const back = useCallback(() => history.back(), [history]);
  return { route, navigate, back, expectArrival, isStill };
}

import type { WebReader } from '@libraryofages/shell';

/**
 * The website shows books, articles and the player with this app's reader when its page says so
 * (`<meta name="cte-reader" content="shared">`, written when the site is packaged). Without the tag the older website
 * reader keeps every reading address. Listen, the daily pages and the unlock page always belong to the older one.
 */
export const sharedReaderPage = (page: Pick<Document, 'querySelector'>): boolean =>
  page.querySelector('meta[name="cte-reader"]')?.getAttribute('content') === 'shared';

/** The unlock page's own contract: it comes back to `return`, and leaves what the person was doing in the session store. */
export function websiteReader(appKey: string, site: Pick<Window, 'location' | 'sessionStorage'>): WebReader {
  // Aquinas's emails and older links start the recording with `listen=1` (its daily readings and its Bible). Once, like an unlock.
  const asked = appKey === 'aquinas' && new URLSearchParams(site.location.search).get('listen') === '1'
    && /^\/(?:read-document\/(?:devotional|learning)|read\/bk_dr1899-[^/]+)\//.test(site.location.pathname);
  let listen = asked ? site.location.pathname : null;
  return {
    unlock: ({ path, intent, dismiss }) => site.location.assign(`/upgrade?${new URLSearchParams({ source: 'content', return: path, intent, ...(dismiss ? { dismiss } : {}) })}`),
    takeResume() {
      const key = `${appKey}:resume-after-unlock`;
      const asked = listen === site.location.pathname;
      listen = null;
      if (asked) return 'listen';
      try {
        const pending = JSON.parse(site.sessionStorage.getItem(key) ?? 'null');
        if (pending?.path !== site.location.pathname + site.location.search || typeof pending.intent !== 'string') return null;
        site.sessionStorage.removeItem(key);
        return pending.intent;
      } catch { return null; }
    },
    returnHere() {
      try { site.sessionStorage.setItem(`${appKey}:reader-return`, site.location.pathname + site.location.search); } catch { /* full or refused: sign-in ends on the account page */ }
    },
  };
}

/** One more page view for each book, article or lesson opened without loading the page (`site-analytics.js` counts the loads). */
export function countOpenings(history: { current(): string; subscribe(listener: () => void): unknown }, site: { _paq?: { push(entry: unknown[]): unknown } }) {
  const reading = () => { const path = history.current().split(/[?#]/)[0]; return /^\/read(?:-document)?\//.test(path) ? path : null; };
  let shown = reading();
  history.subscribe(() => {
    const now = reading();
    // The address changes with every page turned; the text is the same. No tracker (not our site, or Do Not Track): nothing.
    if (now && now !== shown) site._paq?.push(['trackPageView']);
    shown = now;
  });
}

/** Another tab signed in, signed out or changed account: start again as that person. (Not while a sign-in link is being used: it works once.) */
export function reloadOnAccountChange(appKey: string, site: Pick<Window, 'location' | 'localStorage' | 'addEventListener'>) {
  site.addEventListener('storage', (event) => {
    if (event.key === `${appKey}:session` && event.oldValue !== event.newValue && !/^\/auth(?:\/|$)/.test(site.location.pathname)) {
      site.location.reload();
    }
  });
  // A page the browser put aside for Back hears nothing: it compares when it is shown again (Safari keeps such pages).
  const session = () => site.localStorage.getItem(`${appKey}:session`);
  let left = session();
  site.addEventListener('pagehide', () => { left = session(); });
  site.addEventListener('pageshow', (event) => { if (event.persisted && session() !== left) site.location.reload(); });
}

interface Early { url: string; token: string | null; answer: Promise<Response> }

/**
 * The page itself asks for the text while this app's code still loads (`window.__cteEarly`). Each answer is used once, for
 * the same address and the same session; anything else goes to the network as always.
 */
export function earlyFetch(early: Early[] | undefined, network: typeof fetch): typeof fetch {
  const waiting = [...(early ?? [])];
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const at = !init?.method || init.method === 'GET'
      ? waiting.findIndex((e) => e.url === String(input) && (e.token ? `Bearer ${e.token}` : undefined) === headers.Authorization) : -1;
    if (at < 0) return network(input, init);
    const [{ answer }] = waiting.splice(at, 1);
    return answer.catch(() => network(input, init));
  }) as typeof fetch;
}

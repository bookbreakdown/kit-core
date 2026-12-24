import type { DailyPart } from '../content';
import { consumerDocumentPath } from '../consumer';
import { useShell } from '../context';
import { listenFromAccess, useListenAction } from '../listen/ListenButton';
import { documentRoute } from '../route';

export function useReadingActions(part: DailyPart | undefined) {
  const shell = useShell();
  const action = useListenAction({
    target: { kind: 'document', document: part?.document ?? { kind: 'learning', id: '' } },
    info: listenFromAccess(part?.access), follow: true,
  });
  const open = (play: boolean) => {
    if (!part) return;
    const route = documentRoute(part.document);
    if (!route) return;
    if (shell.sharedBrowserReader) {
      const query = new URLSearchParams({ date: part.document.id });
      if (play) query.set('listen', '1');
      const target = consumerDocumentPath(part.document) + '?' + query;
      if (part.access.state === 'locked') {
        const offer = new URLSearchParams({ source: 'content', return: target, dismiss: window.location.pathname + window.location.search });
        if (play) offer.set('intent', 'listen');
        window.location.assign('/upgrade?' + offer);
      } else window.location.assign(target);
    } else if (part.access.state === 'locked') shell.showOffer(part.access.offerKey ?? null);
    else if (play) void action.press();
    else shell.navigate(route);
  };
  return { listen: () => open(true), read: () => open(false), busy: action.busy, error: action.error ?? action.note };
}

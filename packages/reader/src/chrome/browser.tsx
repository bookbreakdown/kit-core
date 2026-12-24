import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

/** True while the reader is shown on a website (`Reader`'s `browser`): the chrome is then usable from a keyboard. */
export const BrowserContext = createContext(false);
export const useBrowser = () => useContext(BrowserContext);

/** The footer's height there: it holds Previous and Next beside the time left. */
export const BROWSER_FOOTER_HEIGHT = 48;
/** The text's width on a wide window, as the website's reader has always set it. */
export const BROWSER_TEXT_WIDTH = 672;

export interface KeyEvent { key: string; preventDefault(): void; stopPropagation(): void }
/** React Native's types have no keyboard or ARIA attributes for a View; React Native Web passes them on. */
export const webProps = (props: Record<string, unknown>) => props as object;

/** A control that keeps the arrow keys for itself, so the page does not turn too. */
const KEEPS_ARROWS = 'input, textarea, select, [contenteditable], [role="slider"], [role="dialog"], [aria-modal="true"]';
export const keepsArrows = (target: EventTarget | null): boolean => !!(target as Element | null)?.closest?.(KEEPS_ARROWS);

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"]):not([aria-disabled="true"])';

/** The controls opened from a button: focus moves to them, and back to that button when they close. A tap on the page moves nothing. */
export function useBarFocus(active: boolean) {
  const ref = useRef<View>(null);
  useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.document) return undefined;
    const bar = ref.current as unknown as HTMLElement | null;
    const before = window.document.activeElement as HTMLElement | null;
    if (!bar?.querySelector || !before || before === window.document.body || before.tagName === 'IFRAME') return undefined;
    bar.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    return () => {
      const now = window.document.activeElement;
      if (before.isConnected && (!now || now === window.document.body || bar.contains(now))) before.focus({ preventScroll: true });
    };
  }, [active]);
  return ref;
}

/**
 * A panel over the page as a keyboard finds it: focus goes in when it opens and back where it was when it closes, Tab stays
 * inside, Escape closes. Returns the ref for the panel's View. `active` false (a phone): nothing happens.
 */
export function useDialogFocus(active: boolean, onClose: () => void, returnTo?: string) {
  const ref = useRef<View>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.document) return undefined;
    const panel = ref.current as unknown as HTMLElement | null;
    if (!panel?.contains) return undefined;
    const before = window.document.activeElement as HTMLElement | null;
    panel.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.getClientRects().length > 0);
      if (!items.length) { e.preventDefault(); return; }
      const now = window.document.activeElement;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (now === first || now === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && now === last) { e.preventDefault(); first.focus(); }
    };
    panel.addEventListener('keydown', onKey);
    return () => {
      panel.removeEventListener('keydown', onKey);
      if (before?.isConnected && before !== window.document.body) { before.focus({ preventScroll: true }); return; }
      // The button that opened it was drawn again meanwhile (the mini player's).
      const id = returnTo ?? before?.dataset?.testid;
      if (id) setTimeout(() => {
        const again = Array.from(window.document.querySelectorAll<HTMLElement>('[data-testid]')).find((x) => x.dataset.testid === id);
        if (window.document.activeElement === window.document.body) again?.focus({ preventScroll: true });
      });
    };
  }, [active, returnTo]);
  return ref;
}

/** A full-screen panel of the host (the player) with the same keyboard rules. Inactive: its children alone. */
/** `returnTo`: the test id of the button that opens it, when that button is not on the screen meanwhile. */
export function ReaderDialog({ active, title, onClose, returnTo, children }: { returnTo?: string; active: boolean; title: string; onClose(): void; children: ReactNode }) {
  return active ? <DialogPanel title={title} onClose={onClose} returnTo={returnTo}>{children}</DialogPanel> : <>{children}</>;
}

function DialogPanel({ title, onClose, returnTo, children }: { returnTo?: string; title: string; onClose(): void; children: ReactNode }) {
  const ref = useDialogFocus(true, onClose, returnTo);
  return <View ref={ref} style={[StyleSheet.absoluteFill, { outlineWidth: 0 }]}
    {...webProps({ role: 'dialog', 'aria-modal': true, 'aria-label': title, tabIndex: -1 })}>{children}</View>;
}

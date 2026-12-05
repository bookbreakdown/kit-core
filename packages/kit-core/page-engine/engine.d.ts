export type TapZone = 'left' | 'center' | 'right';

export interface PageEngineOptions {
  onPage?(page: number, count: number, offsetPct: number): void;
  onTap?(zone: TapZone): void;
  onNavigate?(): void;
  /** Fires when next()/prev() (from any source: API, tap zone, swipe, key) had no page to move to. */
  onEdge?(direction: 'next' | 'prev'): void;
  tapZones?: boolean;
  swipe?: boolean;
  keyboard?: boolean;
  resizeDebounceMs?: number;
  /** Page-turn slide in ms; the page also follows a dragging finger. 0 (default) = instant. */
  animateMs?: number;
  /** Class follow() puts on the narrated element. Default 'ra-on'. */
  followClass?: string;
}

export interface PageEngine {
  layout(): void;
  next(): boolean;
  prev(): boolean;
  goTo(page: number, animate?: boolean): boolean;
  goToPct(pct: number): void;
  relayoutKeepingPosition(): void;
  offsetPct(): number;
  /** Read-along: mark `el` (null clears) and turn, animated, to the page holding `frac` (0..1) of it. True when the page changed. */
  follow(el: Element | null, frac?: number, word?: number): boolean;
  /** The page holding `frac` (0..1) of `el`, or null when it is not laid out in this column. */
  pageOfElement(el: Element, frac?: number): number | null;
  destroy(): void;
  readonly page: number;
  readonly count: number;
  readonly width: number;
}

export function createPageEngine(container: HTMLElement, options?: PageEngineOptions): PageEngine;

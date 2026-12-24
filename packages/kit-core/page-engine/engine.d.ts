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
}

export interface PageEngine {
  layout(): void;
  next(): boolean;
  prev(): boolean;
  goTo(page: number, animate?: boolean): boolean;
  goToPct(pct: number): void;
  relayoutKeepingPosition(): void;
  offsetPct(): number;
  /** Read-along: turn to the word’s page and mark it during speech. Missing or unresolved words clear the mark. True when the page changed. */
  follow(el: Element | null, frac?: number, word?: number, silent?: boolean): boolean;
  /** The page holding `frac` (0..1) of `el`, or null when it is not laid out in this column. */
  pageOfElement(el: Element, frac?: number): number | null;
  /**
   * The first word on the page, counted from the start of the chapter as `follow` counts words: the same place on any screen
   * and at any type size. `root` holds the chapter's blocks (default: the column). Null when no word starts here.
   */
  firstWord(root?: Element): number | null;
  /** Turn to the page holding that word. True when the page changed. */
  goToWord(index: number, root?: Element): boolean;
  destroy(): void;
  readonly page: number;
  readonly count: number;
  readonly width: number;
}

export function createPageEngine(container: HTMLElement, options?: PageEngineOptions): PageEngine;

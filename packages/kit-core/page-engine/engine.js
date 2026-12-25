/**
 * The page engine: CSS multi-column pagination with a translateX per page, swipe and tap
 * zones, keyboard, and relayout that keeps the reader on the same text. Plain ES2020, no
 * dependencies, no framework: imported by the website's reader (Vite), by the kit reader's
 * iframe/WebView document (as injected source text), and by the harness.
 *
 * `container` is the clipping element; its first element child is the column element
 * that receives `column-width` and the transform (exactly the DOM shape the website's
 * ReaderPage uses).
 */
export function createPageEngine(container, options = {}) {
  const opts = {
    onPage: () => {},
    onTap: () => {},
    onNavigate: () => {},
    onEdge: () => {},
    tapZones: true,
    swipe: true,
    keyboard: true,
    resizeDebounceMs: 300,
    // Page-turn slide in ms (Kindle-style: the page follows the finger, then slides). 0 = instant.
    animateMs: 0,
    ...options,
  };

  const column = container.firstElementChild;
  if (!column) throw new Error('createPageEngine: container has no column element');

  let width = 0;
  let page = 0;
  let count = 1;
  let destroyed = false;

  function applyColumnStyles() {
    width = container.clientWidth;
    column.style.columnWidth = width > 0 ? `${width}px` : '100%';
    column.style.columnGap = '0px';
    column.style.columnFill = 'auto';
    column.style.height = '100%';
  }

  // Only a page turn (or the snap back after a short drag) animates; layout, jumps and relayouts are instant.
  function applyTransform(animate = false) {
    column.style.transition = animate && opts.animateMs > 0 ? `transform ${opts.animateMs}ms ease-out` : 'none';
    column.style.transform = width > 0 ? `translateX(-${page * width}px)` : 'none';
  }

  // While a finger drags, the page follows it; past the first or last page it moves a third as far (a pull, not a turn).
  function dragTo(dx) {
    if (!(width > 0) || opts.animateMs <= 0) return;
    const atEdge = (dx > 0 && page === 0) || (dx < 0 && page === count - 1);
    const offset = atEdge ? dx / 3 : dx;
    column.style.transition = 'none';
    column.style.transform = `translateX(${-page * width + offset}px)`;
  }

  function measure() {
    const prev = column.style.transform;
    column.style.transform = 'none';
    const scrollW = column.scrollWidth;
    column.style.transform = prev;
    count = Math.max(1, Math.ceil(scrollW / Math.max(width, 1)));
    if (page > count - 1) page = count - 1;
  }

  // The anchor is captured after every change, under the layout the reader is looking at,
  // so a later relayout (font, theme, resize) can find the same text even though the
  // style change has already invalidated the old layout by the time it runs.
  // Consecutive relayouts (a font stepper, a resize) keep the same anchor, otherwise each
  // step would re-anchor on the new top line and the position would creep backwards.
  let lastAnchor = null;
  function emit(fromRelayout = false) {
    opts.onPage(page, count, offsetPct());
    if (!fromRelayout || !lastAnchor || !lastAnchor.node.isConnected) lastAnchor = anchorAt();
  }

  function offsetPct() {
    return count <= 1 ? 0 : Math.round((page / (count - 1)) * 100);
  }

  function layout() {
    if (destroyed) return;
    applyColumnStyles();
    // Two frames: the column width must be painted before scrollWidth reflects the real pagination.
    measure();
    applyTransform();
    emit();
  }

  function goTo(n, animate = false) {
    const target = Math.max(0, Math.min(count - 1, Math.floor(n)));
    if (target === page) return false;
    page = target;
    applyTransform(animate);
    emit();
    return true;
  }

  function next() {
    const moved = goTo(page + 1, true);
    if (!moved) { applyTransform(true); opts.onEdge('next'); }
    return moved;
  }

  function prev() {
    const moved = goTo(page - 1, true);
    if (!moved) { applyTransform(true); opts.onEdge('prev'); }
    return moved;
  }

  function goToPct(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    const target = count <= 1 ? 0 : Math.round((clamped / 100) * (count - 1));
    page = target;
    applyTransform();
    emit();
  }

  // --- anchoring: the first visible text position survives a relayout exactly -----------
  function anchorAt() {
    const rect = container.getBoundingClientRect();
    const probe = (x, y) => {
      if (document.caretRangeFromPoint) {
        const r = document.caretRangeFromPoint(x, y);
        return r ? { node: r.startContainer, offset: r.startOffset } : null;
      }
      if (document.caretPositionFromPoint) {
        const p = document.caretPositionFromPoint(x, y);
        return p ? { node: p.offsetNode, offset: p.offset } : null;
      }
      return null;
    };
    // A point in padding resolves to the nearest caret, which can sit on another page;
    // only an anchor that lays out on the current page is trusted.
    for (const dy of [6, 30, 60, 110, 180, 260, 360]) {
      for (const dx of [44, 6]) {
        const a = probe(rect.left + dx, rect.top + dy);
        if (a && a.node && a.node.nodeType === 3 && column.contains(a.node) && pageOf(a) === page) return a;
      }
    }
    return null;
  }

  function pageOf(anchor) {
    if (!anchor.node.isConnected) return null;
    const len = anchor.node.length || 0;
    const range = document.createRange();
    try {
      range.setStart(anchor.node, Math.min(anchor.offset, len));
      range.setEnd(anchor.node, Math.min(anchor.offset + 1, len));
    } catch (e) { return null; }
    const rects = range.getClientRects();
    const r = rects.length ? rects[0] : range.getBoundingClientRect();
    const x = r.left - column.getBoundingClientRect().left;
    if (!(width > 0) || !Number.isFinite(x)) return null;
    return Math.max(0, Math.min(count - 1, Math.floor((x + 1) / width)));
  }

  function relayoutKeepingPosition() {
    const anchor = lastAnchor || anchorAt();
    const pct = offsetPct();
    const before = { page, count };
    applyColumnStyles();
    measure();
    // No text to hold on to (a picture fills the page, or the words were redrawn): the same number of pages keeps the page, as a whole
    // percentage is too coarse in a long chapter.
    const target = (anchor ? pageOf(anchor) : null) ?? (count === before.count ? before.page : null);
    if (target === null) { goToPct(pct); return; }
    page = target;
    applyTransform();
    emit(true);
  }

  // --- read-along: follow the spoken word, leaving silence unmarked -----
  // The page holding a position inside an element, or an unmarked word's DOM range.
  function pageOfTarget(target, frac) {
    if (!(width > 0)) return null;
    // Measuring against the column also cancels its translation mid-turn.
    const left = column.getBoundingClientRect().left;
    const pages = [];
    for (const r of target.getClientRects()) {
      if (r.width <= 0 && r.height <= 0) continue;
      const p = Math.floor((r.left - left + 1) / width);
      if (!pages.includes(p)) pages.push(p);
    }
    if (!pages.length) return null;
    pages.sort((a, b) => a - b);
    const f = Math.max(0, Math.min(0.999, Number(frac) || 0));
    return Math.max(0, Math.min(count - 1, pages[Math.min(pages.length - 1, Math.floor(f * pages.length))]));
  }

  function pageOfElement(el, frac = 0) {
    return el?.isConnected ? pageOfTarget(el, frac) : null;
  }

  // One marked word at a time. Turning is a normal page turn (onPage fires), so a host's saved
  // position follows the narration. A missing word clears the mark without moving the reader.
  let followedWord = null;
  function clearFollow() {
    const parent = followedWord?.parentNode;
    if (parent) {
      while (followedWord.firstChild) parent.insertBefore(followedWord.firstChild, followedWord);
      parent.removeChild(followedWord);
      parent.normalize();
    }
    followedWord = null;
  }

  function* countedText(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: node => node.parentElement?.closest('sup, [data-ra-skip]')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) yield node;
  }

  function wordRange(el, index) {
    for (const node of countedText(el)) {
      for (const match of node.data.matchAll(/\S+/g)) {
        if (index-- !== 0) continue;
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        return range;
      }
    }
    return null;
  }

  function follow(el, _frac = 0, word, silent = false) {
    clearFollow();
    if (!el?.isConnected || !Number.isInteger(word) || word < 0) return false;
    const range = wordRange(el, word);
    if (!range) return false;
    if (!silent) {
      followedWord = document.createElement('span');
      followedWord.className = 'ra-w';
      range.surroundContents(followedWord);
    }
    const target = pageOfTarget(followedWord ?? range, 0);
    return target !== null && target !== page ? goTo(target, true) : false;
  }

  // --- the exact place: the first word on the page, counted from the start of the chapter ---
  // Words are counted as follow() counts them, so the number means the same on any screen and at any type size.
  const wordCounts = new WeakMap(); // block element -> words; its text does not change while it is shown
  function countWords(block) {
    if (!wordCounts.has(block)) {
      let n = 0;
      for (const node of countedText(block)) n += node.data.match(/\S+/g)?.length ?? 0;
      wordCounts.set(block, n);
    }
    return wordCounts.get(block);
  }

  function firstWord(root = column) {
    if (!(width > 0)) return null;
    const blocks = [...root.children];
    // The first block that starts on this page or a later one: the page's first word is in it or in the one before.
    let low = 0;
    for (let high = blocks.length; low < high;) {
      const middle = (low + high) >> 1;
      let at = middle;
      while (at < high && pageOfTarget(blocks[at], 0) === null) at += 1; // Nothing drawn: ask the next one.
      if (at < high && pageOfTarget(blocks[at], 0) < page) low = at + 1; else high = middle;
    }
    let before = 0;
    for (let i = 0; i < low - 1; i += 1) before += countWords(blocks[i]);
    for (let i = Math.max(0, low - 1); i < blocks.length; i += 1) {
      const start = pageOfTarget(blocks[i], 0);
      if (start !== null && start > page) return null;
      const words = countWords(blocks[i]);
      let first = 0;
      for (let high = words; first < high;) {
        const middle = (first + high) >> 1;
        if ((pageOfTarget(wordRange(blocks[i], middle), 0) ?? 0) < page) first = middle + 1; else high = middle;
      }
      if (first < words) return pageOfTarget(wordRange(blocks[i], first), 0) === page ? before + first : null;
      before += words;
    }
    return null;
  }

  function goToWord(index, root = column) {
    let left = index;
    for (const block of root.children) {
      const words = countWords(block);
      if (left < words) return follow(block, 0, left, true);
      left -= words;
    }
    return false;
  }

  // --- gestures -------------------------------------------------------------------------
  let touch = null;
  // A touch browser follows every tap with compatibility mouse events (mousedown/mouseup), so
  // without this a tap counted twice: a side tap turned two pages and a centre tap opened the
  // chrome and closed it again (Android WebView, 2026-10-12). Mouse input is ignored for a
  // moment after any touch.
  let lastTouchAt = 0;
  const MOUSE_AFTER_TOUCH_MS = 800;
  function onTouchStart(e) {
    lastTouchAt = Date.now();
    if (!e.touches || e.touches.length === 0) return;
    touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dragging: false };
  }
  function onTouchMove(e) {
    if (!touch || !opts.swipe || !e.touches || e.touches.length === 0) return;
    const dx = e.touches[0].clientX - touch.x;
    const dy = e.touches[0].clientY - touch.y;
    if (!touch.dragging && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) touch.dragging = true;
    if (touch.dragging) dragTo(dx);
  }
  function onTouchEnd(e) {
    lastTouchAt = Date.now();
    if (!touch || !e.changedTouches || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - touch.x;
    const dy = e.changedTouches[0].clientY - touch.y;
    const startX = touch.x;
    const dragged = touch.dragging;
    touch = null;
    if (opts.swipe && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      opts.onNavigate();
      if (dx < 0) next(); else prev();
      return;
    }
    if (dragged) { applyTransform(true); return; }
    if (opts.tapZones && Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      tapAt(startX);
    }
  }
  let mouse = null;
  function onMouseDown(e) {
    if (Date.now() - lastTouchAt < MOUSE_AFTER_TOUCH_MS) { mouse = null; return; }
    mouse = { x: e.clientX, y: e.clientY };
  }
  function onMouseUp(e) {
    if (!mouse) return;
    const dx = e.clientX - mouse.x;
    const dy = e.clientY - mouse.y;
    const x = mouse.x;
    mouse = null;
    if (opts.tapZones && Math.abs(dx) < 10 && Math.abs(dy) < 10) tapAt(x);
  }
  function tapAt(clientX) {
    const rect = container.getBoundingClientRect();
    const rel = (clientX - rect.left) / Math.max(rect.width, 1);
    const zone = rel < 1 / 3 ? 'left' : rel > 2 / 3 ? 'right' : 'center';
    opts.onTap(zone);
    if (zone !== 'center') opts.onNavigate();
    if (zone === 'left') prev();
    if (zone === 'right') next();
  }
  function onKey(e) {
    if (!opts.keyboard) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); opts.onNavigate(); next(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); opts.onNavigate(); prev(); }
  }

  container.addEventListener('touchstart', onTouchStart, { passive: true });
  container.addEventListener('touchmove', onTouchMove, { passive: true });
  container.addEventListener('touchend', onTouchEnd, { passive: true });
  container.addEventListener('mousedown', onMouseDown);
  container.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKey);

  let resizeTimer = null;
  const observer = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { if (!destroyed && container.clientWidth !== width) relayoutKeepingPosition(); }, opts.resizeDebounceMs);
      })
    : null;
  if (observer) observer.observe(container);

  function destroy() {
    destroyed = true;
    clearFollow();
    container.removeEventListener('touchstart', onTouchStart);
    container.removeEventListener('touchmove', onTouchMove);
    container.removeEventListener('touchend', onTouchEnd);
    container.removeEventListener('mousedown', onMouseDown);
    container.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('keydown', onKey);
    clearTimeout(resizeTimer);
    if (observer) observer.disconnect();
  }

  return {
    layout,
    next,
    prev,
    goTo,
    goToPct,
    relayoutKeepingPosition,
    offsetPct,
    follow,
    pageOfElement,
    firstWord,
    goToWord,
    destroy,
    get page() { return page; },
    get count() { return count; },
    get width() { return width; },
  };
}

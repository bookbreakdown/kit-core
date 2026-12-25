import type { Theme } from '@libraryofages/kit-core';
import type { ReaderSettings } from './types';

/**
 * The HTML document a PageHost loads: theme as CSS variables, typography from the settings,
 * the column container the engine expects, and the bridge that turns engine events into
 * messages and host commands into engine calls. Works inside an iframe (web) or a WebView.
 */
export interface ReaderDocumentInput {
  bodyHtml: string;
  theme: Theme;
  settings: ReaderSettings;
  engineSource: string;
  /** Optional extra CSS the host wants inside the page (fonts, print tweaks). */
  extraCss?: string;
  /** Draw verse numbers (`<sup class="v">`). Default true; false hides them (their anchors still work). */
  verseNumbers?: boolean;
  /** Q&A reveal (G3d): the words on a covered answer ("Show answer"), from the host's labels. */
  revealLabel?: string;
}

/** A label as a CSS string literal (for `content:`), safe inside the page's <style>. */
export function cssString(label: string): string {
  return `"${(label || '').replace(/[\\"]/g, (c) => `\\${c}`).replace(/[\r\n\f]+/g, ' ').replace(/</g, '\\3c ')}"`;
}

export type HostMessage =
  | { type: 'ready' }
  | {
    type: 'page'; page: number; count: number; offsetPct: number; /** The reader's own touch, key or click turned it. */ user?: boolean;
    /** Structured text only: the path of the anchor the page is in (the last block or verse starting on or before it). */
    anchor?: string;
    /** Text without anchors: the page's first word, counted from the start of the chapter (or the word a jump is holding). */
    word?: number;
  }
  | { type: 'tap'; zone: 'left' | 'center' | 'right' }
  | { type: 'edge'; direction: 'next' | 'prev' }
  | { type: 'key'; key: 'ArrowLeft' | 'ArrowRight' }
  | { type: 'selection'; action: 'copy' | 'share' | 'define'; text: string }
  /** Annotations: the reader tapped a note mark in the page. */
  | { type: 'note'; id: string }
  /** Q&A reveal (G3d): an answer was uncovered, by the reader's tap (`user`) or because the narration reached it. */
  | { type: 'reveal'; path: string; user: boolean }
  | { type: 'error'; message: string };

export type HostCommand =
  | { cmd: 'handshake' }
  | { cmd: 'next' }
  | { cmd: 'prev' }
  | { cmd: 'goTo'; page: number }
  | { cmd: 'goToPct'; pct: number }
  | { cmd: 'relayout' }
  | { cmd: 'setSettings'; vars: string }
  | { cmd: 'setBody'; bodyHtml: string }
  /**
   * Read-along: follow the word inside the block. Silence retains its page without a mark. A null block clears the mark.
   */
  | { cmd: 'follow'; block: number | null; frac?: number; word?: number; silent?: true }
  /**
   * Structural anchors: turn to the page holding the block or verse at `path`. The page keeps holding it through a
   * relayout (text settings, rotation) until the reader turns away or read-along moves the page.
   */
  | { cmd: 'goToAnchor'; path: string }
  /** Text without anchors: turn to the page holding this word of the chapter, and keep holding it as goToAnchor does. */
  | { cmd: 'goToWord'; word: number }
  /**
   * Annotations: draw these note marks (replacing any drawn before). Each underlines words start…end (inclusive, counted as
   * read-along counts them) of the block or verse at `path`; null start/end marks the anchored text up to the next verse.
   */
  | { cmd: 'marks'; marks: PageMark[] }
  /** Q&A reveal (G3d): uncover the answer at `path` (with the rest of its answer), e.g. to restore what was revealed. */
  | { cmd: 'reveal'; path: string };

export interface PageMark { id: string; path: string; start: number | null; end: number | null; state: 'free' | 'preview' | 'locked' }

const LINE_HEIGHTS = { 1: 1.5, 2: 1.8, 3: 2.1 } as const;
const MARGINS = { 1: 12, 2: 24, 3: 36 } as const;

export function themeVariables(theme: Theme, settings: ReaderSettings): string {
  const family = settings.fontFamily === 'serif' ? theme.fonts.serif : settings.fontFamily === 'sans' ? theme.fonts.sans : 'system-ui, sans-serif';
  return [
    `--bg: ${theme.colors.background}`,
    `--fg: ${theme.colors.text}`,
    `--muted: ${theme.colors.muted}`,
    `--accent: ${theme.colors.accent}`,
    `--surface: ${theme.colors.surface}`,
    `--border: ${theme.colors.border}`,
    ...(theme.colors.highlight ? [`--hl: ${theme.colors.highlight}`] : []),
    ...(theme.colors.onHighlight ? [`--hl-fg: ${theme.colors.onHighlight}`] : []),
    ...(theme.colors.ornament ? [`--orn: ${theme.colors.ornament}`] : []),
    `--font: ${family}`,
    `--serif: ${theme.fonts.serif}`,
    `--sans: ${theme.fonts.sans}`,
    `--size: ${settings.fontSize}px`,
    `--leading: ${LINE_HEIGHTS[settings.lineSpacing] ?? 1.8}`,
    `--margin: ${MARGINS[settings.margins] ?? 24}px`,
    `--align: ${settings.align === 'justify' ? 'justify' : 'left'}`,
    `--dim: ${Math.max(0, Math.min(1, 1 - settings.brightness))}`,
  ].join('; ');
}

export function buildReaderDocument(input: ReaderDocumentInput): string {
  const vars = themeVariables(input.theme, input.settings);
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
  :root { ${vars}; }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg); overflow: hidden; -webkit-text-size-adjust: 100%; }
  #container { position: absolute; inset: 0; overflow: hidden; }
  #column { height: 100%; box-sizing: border-box; padding-top: 1.5rem; padding-bottom: 1.5rem; font-family: var(--font); font-size: var(--size); line-height: var(--leading); text-align: var(--align); }
  /* Page margins live on the blocks, so each column fragment keeps them and pages stay exactly one width apart. */
  #column > * { margin-left: var(--margin); margin-right: var(--margin); }
  #column p, #column li, #column blockquote { text-align: var(--align); }
  #column h1, #column h2, #column h3 { text-align: center; }
  /* A table or diagram kept as it was printed: smaller, and it wraps. Nothing may run off the page. */
  #column pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.7em; line-height: 1.5; text-align: left; margin-top: 0; margin-bottom: 1.4em; }
  /* A picture is never wider or taller than the page, and never cut across two. A tap enlarges it.
     Canvas in the light scheme is paper: line drawings with a clear ground stay readable in a dark theme. */
  #column img { display: block; max-width: 100%; max-height: 52vh; width: auto; height: auto; margin: 0 auto; object-fit: contain; break-inside: avoid; -webkit-column-break-inside: avoid; color-scheme: light; background: Canvas; cursor: zoom-in; }
  #column p:has(img) { break-inside: avoid; }
  /* A first letter drawn as a picture is part of its line. */
  #column img[title^="loa-initial-"] { display: inline-block; height: 1.6em; background: none; cursor: auto; vertical-align: baseline; }
  #column p:has(img[title^="loa-initial-"]) { break-inside: auto; }
  /* A table fits the page: smaller, and its cells wrap. It runs on over the pages between rows. */
  #column table { box-sizing: border-box; width: 100%; border-collapse: collapse; margin-top: 0; margin-bottom: 1.4em; font-size: 0.75em; line-height: 1.4; text-align: left; overflow-wrap: anywhere; }
  #column > table { width: calc(100% - 2 * var(--margin)); }
  #column th, #column td { border: 1px solid var(--border); padding: 0.2em 0.4em; vertical-align: top; }
  #column tr { break-inside: avoid; -webkit-column-break-inside: avoid; }
  #picture { position: absolute; inset: 0; z-index: 2; overflow: auto; background: var(--bg); -webkit-overflow-scrolling: touch; }
  #picture[hidden] { display: none; }
  #picture img { display: block; min-width: 100%; max-width: none; height: auto; color-scheme: light; background: Canvas; }
  #picture button { position: fixed; top: 0.6rem; right: 0.6rem; width: 2.75rem; height: 2.75rem; border: 1px solid var(--border); border-radius: 50%; background: var(--surface); color: var(--fg); font: 1.4rem/1 var(--sans); }
  .mb-4 { margin-top: 0; margin-bottom: 1em; } .mb-1 { margin-bottom: 0.25em; }
  .text-3xl { font-size: 1.6em; } .text-2xl { font-size: 1.4em; } .text-xl { font-size: 1.2em; } .text-lg { font-size: 1.1em; }
  .font-bold { font-weight: 700; } .font-semibold { font-weight: 600; } .italic { font-style: italic; } .opacity-80 { opacity: .8; }
  .mt-8 { margin-top: 2em; } .mb-6 { margin-bottom: 1.5em; } .mt-6 { margin-top: 1.5em; } .mb-3 { margin-bottom: .75em; } .mt-4 { margin-top: 1em; } .mb-2 { margin-bottom: .5em; } .my-4 { margin-top: 1em; margin-bottom: 1em; } .my-8 { margin-top: 2em; margin-bottom: 2em; }
  .pl-4 { padding-left: 1em; } .pl-6 { padding-left: 1.5em; } .list-disc { list-style: disc; } .list-decimal { list-style: decimal; }
  .border-l-2 { border-left: 2px solid currentColor; opacity: .85; }
  /* Read-along mark. The surface line is for WebViews without color-mix (Chrome < 111). */
  #column > .ra-on { background: var(--surface); border-radius: 2px; transition: background-color 200ms ease-out; }
  @supports (background: color-mix(in srgb, currentColor 10%, transparent)) { #column > .ra-on { background: color-mix(in srgb, var(--accent) 18%, transparent); } }
  /* Word timing: only the spoken word is marked (the theme's highlight token when it has one). */
  .ra-w { background: var(--hl, var(--surface)); border-radius: 3px; color: var(--hl-fg, inherit); box-decoration-break: clone; -webkit-box-decoration-break: clone; }
  @supports (background: color-mix(in srgb, currentColor 10%, transparent)) { .ra-w { background: var(--hl, color-mix(in srgb, var(--accent) 35%, transparent)); } }
  /* Verse numbers (structural anchors): a small raised number before the verse, Kindle Bible style. */
  sup.v { font-size: 0.62em; line-height: 0; vertical-align: super; font-weight: 600; color: var(--orn, var(--accent)); margin-right: 0.22em; font-style: normal; -webkit-user-select: none; user-select: none; }
  ${input.verseNumbers === false ? 'sup.v { display: none; }' : ''}
  /* Brightness below 1 darkens what is under it: the same result as a black overlay at opacity --dim, with no colour of its own. */
  #dim { position: absolute; inset: 0; pointer-events: none; -webkit-backdrop-filter: brightness(calc(1 - var(--dim))); backdrop-filter: brightness(calc(1 - var(--dim))); }
  /* Block roles (one-app G3b): styled from the theme's tokens only. Padding, not margin, so pages stay one width apart. */
  #column > [data-role="scripture"] { font-family: var(--serif); padding-left: 1em; padding-right: 1em; }
  #column > [data-role="prayer"] { font-style: italic; text-align: center; padding-left: 1.5em; padding-right: 1.5em; }
  #column > [data-role="reflection"] { color: var(--muted); border-left: 2px solid var(--orn, var(--accent)); padding-left: 0.9em; }
  #column > [data-role="quote"] { font-style: italic; border-left: 2px solid var(--border); padding-left: 0.9em; }
  /* Parallel texts (one-app G3c): the second edition's block under the one it stands beside. */
  #column > [data-role="parallel"] { color: var(--muted); font-family: var(--sans); font-size: 0.92em; border-left: 1px dashed var(--border); padding-left: 0.9em; }
  /* A hold: a range this edition does not carry, with its notice in its place. */
  #column > .hold { font-family: var(--sans); font-size: 0.88em; color: var(--muted); background: var(--surface); border: 1px dashed var(--border); border-radius: 6px; padding: 0.6em 0.8em; text-align: left; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
  /* Note marks (annotations): a dotted underline in the ornament colour, no box, so marking never moves the text. */
  .an { text-decoration-line: underline; text-decoration-style: dotted; text-decoration-color: var(--orn, var(--accent)); text-decoration-thickness: 2px; text-underline-offset: 0.2em; cursor: pointer; }
  .an[data-state="locked"] { text-decoration-style: dashed; text-decoration-color: var(--muted); }
  .annotation-icon { display: inline-flex; align-items: center; justify-content: center; vertical-align: baseline; margin-inline: 0.22em; width: 1.35em; height: 1.35em; padding: 0; border: 1px solid var(--orn, var(--accent)); border-radius: 50%; background: var(--surface); color: var(--text); font: 700 0.85em/1 var(--sans); cursor: pointer; }
  /* Q&A reveal (one-app G3d): a question, and its answer covered by a box with the host's label until tapped. */
  #column > [data-role="question"] { font-weight: 600; break-after: avoid; -webkit-column-break-after: avoid; }
  #column > [data-role="answer"] { border-left: 2px solid var(--orn, var(--accent)); padding-left: 0.9em; }
  #column > [data-role="answer"]:not(.shown) { font-size: 0; line-height: 0; color: transparent; margin-bottom: var(--size); padding: 0.55rem 0.8rem; background: var(--surface); border: 1px dashed var(--border); border-radius: 6px; cursor: pointer; -webkit-user-select: none; user-select: none; }
  #column > [data-role="answer"]:not(.shown) img { display: none; }
  #column > [data-role="answer"]:not(.shown)::before { content: ${cssString(input.revealLabel || 'Show answer')}; font-family: var(--sans); font-size: calc(var(--size) * 0.9); line-height: var(--leading); color: var(--accent); }
  #column > [data-role="answer"]:not(.shown) + [data-role="answer"]:not(.shown) { display: none; }
  ${input.extraCss || ''}
</style></head>
<body>
<div id="container"><div id="column">${input.bodyHtml}</div></div>
<div id="picture" role="dialog" aria-modal="true" hidden><img alt=""><button type="button" aria-label="Close picture">&times;</button></div>
<div id="dim"></div>
<script type="module">
${input.engineSource}
const post = (m) => {
  const s = JSON.stringify(m);
  if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) window.ReactNativeWebView.postMessage(s);
  else if (window.parent && window.parent !== window) window.parent.postMessage(s, '*');
};
const container = document.getElementById('container');
let engine;
// A page change within a moment of the reader's own touch, click or key is theirs; anything else (restore, follow) is not.
let userAt = 0;
let wordHold = null;
const userInput = () => { userAt = Date.now(); anchorHold = null; wordHold = null; };
container.addEventListener('touchend', userInput, { passive: true });
container.addEventListener('mouseup', userInput);
window.addEventListener('keydown', userInput);
// --- structural anchors: [data-path] blocks and sup[data-anchor] verse numbers ---
let anchorHold = null;
const anchorPath = (el) => el.getAttribute('data-path') || el.getAttribute('data-anchor');
function anchorElement(path) {
  if (typeof path !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9.:_-]*$/.test(path)) return null;
  const column = document.getElementById('column');
  return column.querySelector('[data-path="' + path + '"]') || column.querySelector('sup[data-anchor="' + path + '"]') || column.querySelector('[data-hold-to="' + path + '"]');
}
// The page's anchor: the first anchored element (document order) that starts on this page, so restoring it lands here
// again; when none starts here (one long block fills the page), the one that started before it and runs on.
function currentAnchor() {
  if (!engine) return undefined;
  const els = document.getElementById('column').querySelectorAll('[data-path], sup[data-anchor]');
  let before;
  for (const el of els) {
    const p = pageOfBlock(el, 0);
    if (p === null) continue;
    if (p === engine.page) return anchorPath(el);
    if (p > engine.page) break;
    before = anchorPath(el);
  }
  return before;
}
function goToAnchor(path) {
  const el = anchorElement(path);
  if (!el) { post({ type: 'error', message: 'anchor not found: ' + path }); return; }
  anchorHold = path;
  const target = pageOfBlock(el, 0);
  if (target !== null && target !== engine.page) engine.goTo(target);
  else emitPage(false);
}
function goToWord(word) {
  wordHold = word;
  if (!engine.goToWord(word)) emitPage(false);
}
// After a relayout the held anchor's page is recomputed, so the verse that was jumped to stays on screen.
function keepAnchor() {
  if (wordHold !== null) { engine.goToWord(wordHold); return; }
  if (!anchorHold) return;
  const el = anchorElement(anchorHold);
  const target = el ? pageOfBlock(el, 0) : null;
  if (target !== null && target !== engine.page) engine.goTo(target);
}
// The page (of this chapter's columns) holding \`frac\` of a block: a block can span pages.
function pageOfBlock(el, frac) {
  const column = document.getElementById('column');
  // A page turn emits before the CSS transition finishes. Measure both rectangles in
  // the moving column's coordinate system so the saved anchor belongs to the new page.
  const left = column.getBoundingClientRect().left;
  const pages = [];
  for (const r of el.getClientRects()) {
    if (r.width <= 0 && r.height <= 0) continue;
    const p = Math.floor((r.left - left + 1) / Math.max(engine.width, 1));
    if (!pages.includes(p)) pages.push(p);
  }
  if (!pages.length) return null;
  pages.sort((a, b) => a - b);
  return pages[Math.min(pages.length - 1, Math.floor(Math.max(0, Math.min(0.999, frac || 0)) * pages.length))];
}
// --- Q&A reveal: an answer stays covered until the reader taps it or the narration reaches it ---
const coveredAnswer = (el) => !!el && el.getAttribute && el.getAttribute('data-role') === 'answer' && !el.classList.contains('shown');
// Uncover the answer holding \`el\` (every covered answer block of the same run), relaying out so pages stay exact.
function reveal(el, user) {
  if (!engine || !coveredAnswer(el)) return false;
  let first = el;
  while (coveredAnswer(first.previousElementSibling)) first = first.previousElementSibling;
  const run = [];
  for (let x = first; coveredAnswer(x); x = x.nextElementSibling) run.push(x);
  for (const x of run) x.classList.add('shown');
  const path = anchorPath(first) || '';
  // The reader's own reveal keeps the answer on screen through the relayout; the narration moves the page itself.
  if (user && path) anchorHold = path;
  engine.relayoutKeepingPosition();
  // A held place (the reader's own reveal, or an earlier goToAnchor) is re-found after the page grows.
  keepAnchor();
  post({ type: 'reveal', path, user: !!user });
  return true;
}
let followBlock = null, followFrac = 0, followWord = null, followSilent = false;
function follow(block, frac, word, silent) {
  followBlock = block; followFrac = frac; followWord = typeof word === 'number' ? word : null; followSilent = silent === true;
  if (block !== null && block !== undefined) { anchorHold = null; wordHold = null; }
  const column = document.getElementById('column');
  const el = block === null || block === undefined ? null : column.children[block] || null;
  if (el) reveal(el, false);
  engine.follow(el, frac, followWord, followSilent);
}
// --- annotations: note marks over word ranges at anchors; a tap on one opens the note (never turns the page) ---
let marks = [];
function clearMarks() {
  for (const icon of document.querySelectorAll('#column .annotation-icon')) icon.remove();
  for (const span of [...document.querySelectorAll('#column span.an')]) {
    const parent = span.parentNode;
    while (span.firstChild) parent.insertBefore(span.firstChild, span);
    parent.removeChild(span);
    parent.normalize();
  }
}
// Text nodes of the anchored text, in order: from a block's start, or from just after a verse number to the next one.
function anchoredTextNodes(el) {
  const column = document.getElementById('column');
  const isVerse = el.tagName === 'SUP';
  let block = el;
  while (block.parentElement && block.parentElement !== column) block = block.parentElement;
  const nodes = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.parentElement && t.parentElement.closest('sup, [data-ra-skip]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  let node;
  while ((node = walker.nextNode())) {
    if (isVerse && !(el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (isVerse) {
      // Stop at the next verse number in the same block.
      const next = [...block.querySelectorAll('sup[data-anchor]')].find((s) => s !== el && (el.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (next && (next.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    }
    nodes.push(node);
  }
  return nodes;
}
// Wrap words start..end (inclusive) of the anchored text, one span per text node it crosses. Returns the spans.
function markWords(el, start, end, id, state) {
  const out = [];
  let i = 0;
  for (const node of anchoredTextNodes(el)) {
    const re = /\\S+/g;
    let m, from = -1, to = -1;
    while ((m = re.exec(node.data))) {
      if ((start === null || i >= start) && (end === null || i <= end)) { if (from < 0) from = m.index; to = m.index + m[0].length; }
      i++;
    }
    if (from < 0) continue;
    const range = document.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    const span = document.createElement('span');
    span.className = 'an';
    span.setAttribute('data-note', id);
    span.setAttribute('data-state', state);
    range.surroundContents(span);
    out.push(span);
  }
  return out;
}
function applyMarks(list) {
  engine.follow(null);
  clearMarks();
  marks = Array.isArray(list) ? list : [];
  for (const mk of marks) {
    const el = mk && anchorElement(mk.path);
    if (!el || typeof mk.id !== 'string') continue;
    // The tree walker is live: wrap from the last matching node backwards would also work; forward is fine because
    // each span only splits nodes already passed.
    const spans = markWords(el, typeof mk.start === 'number' ? mk.start : null, typeof mk.end === 'number' ? mk.end : null, mk.id, mk.state || 'locked');
    const last = spans[spans.length - 1];
    if (!last) continue;
    const icon = document.createElement('button');
    icon.type = 'button';
    icon.className = 'annotation-icon';
    icon.setAttribute('data-ra-skip', '');
    icon.setAttribute('aria-label', 'Open annotation');
    icon.textContent = 'i';
    icon.addEventListener('click', (event) => {
      event.stopPropagation();
      post({ type: 'note', id: mk.id });
    });
    last.after(icon);
  }
  engine.relayoutKeepingPosition();
  if (followBlock !== null) follow(followBlock, followFrac, followWord, followSilent);
}
// --- pictures: a tap shows one at its full size, over the page ---
const pictureBox = document.getElementById('picture');
const isPicture = (el) => !!el && el.tagName === 'IMG' && !(el.title || '').startsWith('loa-initial-') && !el.closest('[data-role="answer"]:not(.shown)');
let pictureFrom = null;
function openPicture(img) {
  const large = pictureBox.querySelector('img');
  large.src = img.currentSrc || img.src; large.alt = img.alt;
  pictureBox.setAttribute('aria-label', img.alt || 'Picture');
  pictureFrom = document.activeElement;
  pictureBox.hidden = false; pictureBox.scrollTo(0, 0);
  pictureBox.querySelector('button').focus({ preventScroll: true });
}
function closePicture() {
  if (pictureBox.hidden) return false;
  pictureBox.hidden = true;
  if (pictureFrom && pictureFrom.focus) pictureFrom.focus({ preventScroll: true });
  return true;
}
pictureBox.addEventListener('click', closePicture);
// The keys belong to the picture while it is open: none turns the page behind it.
window.addEventListener('keydown', (e) => {
  if (pictureBox.hidden) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Escape') e.stopImmediatePropagation();
  if (e.key === 'Tab') e.preventDefault(); // Its one button keeps the focus.
  if (e.key === 'Escape') closePicture();
}, true);
let noteDown = null;
const column0 = document.getElementById('column');
const notePoint = (e) => (e.changedTouches && e.changedTouches[0]) || e;
const onNoteDown = (e) => { const p = notePoint(e); noteDown = { x: p.clientX, y: p.clientY }; };
const onNoteUp = (e) => {
  if (e.target?.closest?.('.annotation-icon')) { noteDown = null; e.stopPropagation(); return; }
  if (isPicture(e.target)) {
    // A tap enlarges it (the click that follows); a swipe that starts on it still turns the page.
    const d = noteDown, p = notePoint(e); noteDown = null;
    if (d && Math.abs(p.clientX - d.x) <= 10 && Math.abs(p.clientY - d.y) <= 10) e.stopPropagation();
    return;
  }
  const t = e.target && e.target.closest ? e.target.closest('span.an') : null;
  const top = (() => { let x = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement; while (x && x.parentElement && x.parentElement !== column0) x = x.parentElement; return x && x.parentElement === column0 ? x : null; })();
  const answer = coveredAnswer(top) ? top : null;
  const d = noteDown; noteDown = null;
  if ((!t && !answer) || !d) return;
  const p = notePoint(e);
  if (Math.abs(p.clientX - d.x) > 10 || Math.abs(p.clientY - d.y) > 10) return;
  // Ours: the engine must not read it as a tap zone (which would turn the page or toggle the chrome).
  e.stopPropagation();
  if (e.cancelable) e.preventDefault();
  if (answer) { reveal(answer, true); return; }
  post({ type: 'note', id: t.getAttribute('data-note') });
};
column0.addEventListener('touchstart', onNoteDown, { passive: true });
column0.addEventListener('mousedown', onNoteDown);
column0.addEventListener('touchend', onNoteUp);
column0.addEventListener('mouseup', onNoteUp);
column0.addEventListener('click', (e) => { if (isPicture(e.target)) openPicture(e.target); });
// A picture can move the text when it arrives: the pages are counted again.
let pictureAt = null;
column0.addEventListener('load', (e) => {
  if (!isPicture(e.target)) return;
  if (pictureAt) clearTimeout(pictureAt);
  pictureAt = setTimeout(() => { if (engine) { engine.relayoutKeepingPosition(); keepAnchor(); } }, 60);
}, true);
function emitPage(user, page, count, offsetPct) {
  const m = { type: 'page', page: page ?? engine.page, count: count ?? engine.count, offsetPct: offsetPct ?? engine.offsetPct(), user };
  // While a jump is held (Go to, a restored place, a deep link) the page reports that verse, not the first one on the
  // page: the saved place is then the verse itself and lands on its page on any screen size (OA-SYNC).
  // A held verse that the edition does not carry resolves to its hold notice, which reports its own path as before.
  const held = anchorHold ? anchorElement(anchorHold) : null;
  const own = held && (held.getAttribute('data-path') === anchorHold || held.getAttribute('data-anchor') === anchorHold);
  const a = hasAnchors ? (own ? anchorHold : currentAnchor()) : undefined;
  if (a) m.anchor = a;
  const w = hasAnchors ? null : wordHold ?? engine.firstWord();
  if (w !== null) m.word = w;
  post(m);
}
let hasAnchors = !!document.querySelector('#column [data-path], #column sup[data-anchor]');
try {
  engine = createPageEngine(container, {
    onPage: (page, count, offsetPct) => emitPage(Date.now() - userAt < 600, page, count, offsetPct),
    onTap: (zone) => post({ type: 'tap', zone }),
    onEdge: (direction) => post({ type: 'edge', direction }),
    keyboard: false,
    animateMs: 260,
  });
  // The engine relays out by itself on a resize (300 ms debounce); the held anchor is re-applied after it.
  let resizeAt = null;
  window.addEventListener('resize', () => { if (resizeAt) clearTimeout(resizeAt); resizeAt = setTimeout(keepAnchor, 360); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); post({ type: 'key', key: e.key }); }
  });
  engine.layout();
  post({ type: 'ready' });
} catch (e) { post({ type: 'error', message: String(e && e.message || e) }); }
window.engine = engine;
function apply(cmd) {
  if (!engine) return;
  switch (cmd.cmd) {
    case 'handshake': engine.layout(); post({ type: 'ready' }); break;
    // The host's keys and buttons close an enlarged picture first; they never turn the page behind it.
    case 'next': if (closePicture()) break; wordHold = null; engine.next(); break;
    case 'prev': if (closePicture()) break; wordHold = null; engine.prev(); break;
    case 'goTo': wordHold = null; engine.goTo(cmd.page); break;
    case 'goToPct': wordHold = null; engine.goToPct(cmd.pct); break;
    case 'relayout': engine.relayoutKeepingPosition(); keepAnchor(); break;
    case 'setSettings': document.documentElement.style.cssText = cmd.vars; engine.relayoutKeepingPosition(); keepAnchor(); break;
    case 'setBody': closePicture(); engine.follow(null); followBlock = null; followWord = null; anchorHold = null; wordHold = null; marks = []; document.getElementById('column').innerHTML = cmd.bodyHtml; hasAnchors = !!document.querySelector('#column [data-path], #column sup[data-anchor]'); engine.layout(); break;
    case 'follow': follow(cmd.block, cmd.frac, cmd.word, cmd.silent); break;
    case 'goToAnchor': goToAnchor(cmd.path); break;
    case 'goToWord': goToWord(cmd.word); break;
    case 'marks': applyMarks(cmd.marks); break;
    case 'reveal': { const el = anchorElement(cmd.path); let top = el; while (top && top.parentElement && top.parentElement.id !== 'column') top = top.parentElement; reveal(top, false); break; }
  }
}
window.__apply = apply;
window.addEventListener('message', (e) => { try { apply(typeof e.data === 'string' ? JSON.parse(e.data) : e.data); } catch {} });
document.addEventListener('message', (e) => { try { apply(JSON.parse(e.data)); } catch {} });
</script>
</body></html>`;
}

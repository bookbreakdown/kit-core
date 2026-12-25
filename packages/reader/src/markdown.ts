import MarkdownIt from 'markdown-it';
import { BLOCK_ROLES } from '@libraryofages/kit-core';

/**
 * Chapter Markdown → HTML with the same element classes the website's ReaderPage gives
 * its ReactMarkdown components, so both readers paginate the same DOM shape.
 */
const CLASSES: Record<string, string> = {
  h1: 'text-3xl font-bold text-center mt-8 mb-6',
  h2: 'text-2xl font-bold text-center mt-8 mb-4',
  h3: 'text-xl font-semibold text-center mt-6 mb-3',
  h4: 'text-lg font-semibold mt-4 mb-2',
  p: 'mb-4',
  blockquote: 'border-l-2 border-current/30 pl-4 my-4 italic opacity-80',
  hr: 'my-8 border-current/20',
  ul: 'list-disc pl-6 mb-4',
  ol: 'list-decimal pl-6 mb-4',
  li: 'mb-1',
};

const md = new MarkdownIt({ html: false, linkify: false, typographer: false });

function addClass(tokenType: string, tag: string) {
  const original = md.renderer.rules[tokenType];
  md.renderer.rules[tokenType] = (tokens, idx, options, env, self) => {
    const cls = CLASSES[tag];
    if (cls) tokens[idx].attrJoin('class', cls);
    return original ? original(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
  };
}

for (const [rule, tag] of Object.entries({
  paragraph_open: 'p', blockquote_open: 'blockquote', hr: 'hr', bullet_list_open: 'ul', ordered_list_open: 'ol', list_item_open: 'li',
})) {
  addClass(rule, tag);
}
// A list shows the numbers its book prints: a browser on its own counts up from the first one, as `1. 1. 1.` asks it to.
md.core.ruler.push('printed_numbers', (state) => {
  const open: (typeof state.tokens)[] = [];
  for (const token of state.tokens) {
    if (token.type === 'ordered_list_open' || token.type === 'bullet_list_open') open.push([]);
    else if (token.type === 'list_item_open') open[open.length - 1]?.push(token);
    else if (token.type === 'ordered_list_close' || token.type === 'bullet_list_close') {
      const items = open.pop() ?? [];
      if (items.length > 1 && items.every((item) => item.info === '1')) continue;
      for (const item of items) if (/^\d+$/.test(item.info)) item.attrSet('value', item.info);
    }
  }
});
// Markdown drops the cells of a row that is longer than its table's heading. Books have such rows: the heading grows instead.
const DELIMITER = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
/** Where a row's own text starts: after its indent and the marks of the quote it stands in. */
const leadOf = (row: string) => /^[ \t]*(?:>[ \t]?)*[ \t]*/.exec(row)![0];
const depthOf = (lead: string) => lead.split('>').length;
/** The row without the bars at its two ends, and how many cells it has. A bar after a backslash is text. */
function parts(row: string): { inner: string; count: number } {
  let inner = row.trim();
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|') && !inner.endsWith('\\|')) inner = inner.slice(0, -1);
  let count = 1;
  for (let at = inner.indexOf('|'); at >= 0; at = inner.indexOf('|', at + 1)) if (inner[at - 1] !== '\\') count += 1;
  return { inner, count };
}
const OTHER_BLOCK = /^(?:`{3}|~{3}|#{1,6}[ \t]|[-*+][ \t]|\d{1,9}[.)][ \t])/;
function wholeRows(source: string): string {
  if (!source.includes('|')) return source;
  const lines = source.split(/\r?\n/);
  let fence = '';
  for (let i = 0; i + 1 < lines.length; i++) {
    const lead = leadOf(lines[i]);
    const text = lines[i].slice(lead.length);
    const mark = /^(?:`{3,}|~{3,})/.exec(text)?.[0] ?? '';
    if (fence) { if (mark[0] === fence[0] && mark.length >= fence.length) fence = ''; continue; }
    if (mark) { fence = mark; continue; }
    const underLead = leadOf(lines[i + 1]);
    const under = lines[i + 1].slice(underLead.length);
    if (!text.includes('|') || !under.includes('|') || /^(?: {4}|\t)/.test(lines[i]) || depthOf(underLead) !== depthOf(lead) || !DELIMITER.test(under)) continue;
    const heading = parts(text);
    if (parts(under).count !== heading.count) continue;
    let most = heading.count;
    let end = i + 2;
    for (; end < lines.length; end++) {
      const rowLead = leadOf(lines[end]);
      const row = lines[end].slice(rowLead.length);
      if (row === '' || depthOf(rowLead) !== depthOf(lead) || OTHER_BLOCK.test(row)) break;
      most = Math.max(most, parts(row).count);
    }
    if (most > heading.count) {
      const longer = (before: string, row: string, cell: string) => `${before}| ${parts(row).inner}|${cell.repeat(most - heading.count)}`;
      lines[i] = longer(lead, text, '  |');
      lines[i + 1] = longer(underLead, under, ' --- |');
    }
    i = end - 1;
  }
  return lines.join('\n');
}
// The converter writes a picture's size into its title, so the page leaves room for it while it loads.
const image = md.renderer.rules.image!;
md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const size = /^loa-(initial|art|plate)-\d+-(\d+)-(\d+)$/.exec(tokens[idx].attrGet('title') ?? '');
  if (size && Number(size[2]) && Number(size[3])) {
    const [width, height] = [Number(size[2]), Number(size[3])];
    tokens[idx].attrSet('width', size[2]); tokens[idx].attrSet('height', size[3]);
    if (size[1] !== 'initial') tokens[idx].attrSet('style', `width: min(100%, ${width}px, ${Math.round(5200 * width / height) / 100}vh); aspect-ratio: ${width} / ${height}`);
  }
  return image(tokens, idx, options, env, self);
};
const headingOpen = md.renderer.rules.heading_open;
md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
  const cls = CLASSES[tokens[idx].tag];
  if (cls) tokens[idx].attrJoin('class', cls);
  return headingOpen ? headingOpen(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
};

// --- structural anchors (one-app G3a; kit-core anchors.ts) ------------------------------------------------------
// `{#path}` at the start of a block → `data-path` on the block element (nothing drawn). `{v:path}` / `{v:path|label}`
// → `<sup class="v" data-anchor="path">label</sup>`, Kindle Bible style. A block that starts with a verse marker takes
// its path too, so read-along, positions and "go to" find the block. Paths are restricted to [A-Za-z0-9.:_-].
const PATH = '[A-Za-z0-9][A-Za-z0-9.:_-]*';
const MARKER_AT = new RegExp(`^\\{(#|v:)(${PATH})(?:\\|([^{}\\n]{1,16}))?\\}`);
// Block attributes (one-app G3b; kit-core anchors.ts): `{.role}` → `data-role` on the block (known roles only, others are
// dropped silently); `{hold:from~to}` → the block is a hold: `class="hold"`, `data-hold`, `data-path` = from, `data-hold-to`.
const ROLE_AT = /^\{\.([a-z][a-z-]{0,23})\}/;
const HOLD_AT = new RegExp(`^\\{hold:(${PATH})(?:~(${PATH}))?\\}`);
const ROLES: readonly string[] = BLOCK_ROLES;
const lastSegment = (path: string) => { const parts = path.split(/[:.]/); return parts[parts.length - 1] || path; };

md.inline.ruler.before('emphasis', 'anchor_marker', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x7b /* { */) return false;
  const rest = state.src.slice(state.pos);
  const role = rest.match(ROLE_AT);
  if (role) {
    if (!silent) state.push('role_marker', '', 0).meta = { role: role[1] };
    state.pos += role[0].length;
    return true;
  }
  const hold = rest.match(HOLD_AT);
  if (hold) {
    if (!silent) state.push('hold_marker', '', 0).meta = { from: hold[1], to: hold[2] && hold[2] !== hold[1] ? hold[2] : null };
    state.pos += hold[0].length;
    return true;
  }
  const m = rest.match(MARKER_AT);
  if (!m) return false;
  if (!silent) {
    if (m[1] === 'v:') {
      const token = state.push('verse_marker', 'sup', 0);
      token.meta = { path: m[2], label: m[3] ?? lastSegment(m[2]) };
    } else {
      const token = state.push('block_anchor', '', 0);
      token.meta = { path: m[2] };
    }
  }
  state.pos += m[0].length;
  return true;
});
md.renderer.rules.verse_marker = (tokens, idx) => {
  const { path, label } = tokens[idx].meta as { path: string; label: string };
  return `<sup class="v" data-anchor="${md.utils.escapeHtml(path)}">${md.utils.escapeHtml(label)}</sup>`;
};
md.renderer.rules.block_anchor = () => '';
md.renderer.rules.role_marker = () => '';
md.renderer.rules.hold_marker = () => '';
const LEADING_MARKERS = new Set(['verse_marker', 'block_anchor', 'role_marker', 'hold_marker']);
// The block's path: its first inline token being an anchor marker puts `data-path` on the enclosing block element.
md.core.ruler.push('anchor_block_path', (state) => {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'inline' || !t.children || !t.children.length) continue;
    if (!LEADING_MARKERS.has(t.children[0].type)) continue;
    // The innermost open token before this inline; climb to the top-level block (a paragraph inside a list item or a
    // blockquote anchors its top-level container, which is what `#column > *` addresses).
    let open = -1;
    for (let j = i - 1; j >= 0; j--) { if (tokens[j].nesting === 1 && tokens[j].level === 0) { open = j; break; } }
    if (open < 0) continue;
    const block = tokens[open];
    // The leading markers, in any order; a verse marker is content and ends them.
    for (const c of t.children) {
      if (!LEADING_MARKERS.has(c.type)) break;
      const meta = c.meta as { path?: string; role?: string; from?: string; to?: string | null };
      if (c.type === 'role_marker') { if (ROLES.includes(meta.role!) && !block.attrGet('data-role')) block.attrSet('data-role', meta.role!); continue; }
      if (c.type === 'hold_marker') {
        if (block.attrGet('data-hold')) continue;
        block.attrJoin('class', 'hold');
        block.attrSet('data-hold', meta.to ? `${meta.from}~${meta.to}` : meta.from!);
        if (meta.to) block.attrSet('data-hold-to', meta.to);
        if (!block.attrGet('data-path')) block.attrSet('data-path', meta.from!);
        continue;
      }
      if (!block.attrGet('data-path')) block.attrSet('data-path', meta.path!);
      if (c.type === 'verse_marker') break;
    }
  }
  return true;
});

/** The `data-path` of each top-level element `renderChapterHtml` emits, in order ('' for one without). */
export function chapterBlockPaths(markdown: string): string[] {
  const out: string[] = [];
  for (const t of md.parse(wholeRows(markdown || ''), {})) {
    if (t.level !== 0 || t.nesting === -1) continue;
    out.push(t.attrGet('data-path') ?? '');
  }
  return out;
}

export function renderChapterHtml(markdown: string): string {
  return md.render(wholeRows(markdown || ''));
}

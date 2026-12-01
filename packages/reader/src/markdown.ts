import MarkdownIt from 'markdown-it';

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
const lastSegment = (path: string) => { const parts = path.split(/[:.]/); return parts[parts.length - 1] || path; };

md.inline.ruler.before('emphasis', 'anchor_marker', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x7b /* { */) return false;
  const m = state.src.slice(state.pos).match(MARKER_AT);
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
// The block's path: its first inline token being an anchor marker puts `data-path` on the enclosing block element.
md.core.ruler.push('anchor_block_path', (state) => {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'inline' || !t.children || !t.children.length) continue;
    const first = t.children[0];
    if (first.type !== 'verse_marker' && first.type !== 'block_anchor') continue;
    // The innermost open token before this inline; climb to the top-level block (a paragraph inside a list item or a
    // blockquote anchors its top-level container, which is what `#column > *` addresses).
    let open = -1;
    for (let j = i - 1; j >= 0; j--) { if (tokens[j].nesting === 1 && tokens[j].level === 0) { open = j; break; } }
    if (open >= 0 && !tokens[open].attrGet('data-path')) tokens[open].attrSet('data-path', (first.meta as { path: string }).path);
  }
  return true;
});

/** The `data-path` of each top-level element `renderChapterHtml` emits, in order ('' for one without). */
export function chapterBlockPaths(markdown: string): string[] {
  const out: string[] = [];
  for (const t of md.parse(markdown || '', {})) {
    if (t.level !== 0 || t.nesting === -1) continue;
    out.push(t.attrGet('data-path') ?? '');
  }
  return out;
}

export function renderChapterHtml(markdown: string): string {
  return md.render(markdown || '');
}

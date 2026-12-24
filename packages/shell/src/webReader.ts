/**
 * A website that shows books, articles and the player with the app's own reader (`ShellHost.webReader`), next to pages that
 * its older website reader still serves (Listen, the daily pages, the unlock page). The host gives the two links between
 * them; without it the shell sends every book address to the older reader, as before.
 */
export interface WebReader {
  /** Open the site's unlock page. `path`: where to come back to; `intent`: what the person was doing there; `dismiss`: where “Not now” leads, when that is another page. */
  unlock(request: { path: string; intent: UnlockIntent; dismiss?: string }): void;
  /** What to go on with at this address after an unlock, once; null when nothing waits here. */
  takeResume(): string | null;
  /** Come back to this address after signing in on the account page. */
  returnHere?(): void;
}
export type UnlockIntent = 'listen' | 'read' | 'email' | `note:${string}`;

const LEGACY_EDITIONS = new Set(['ed_v83-cooper-maclean-1902', 'ed_v88-tattam-1848']);
const LEGACY_PARAGRAPH = /^p(\d+)$/;

/**
 * Two books once numbered their paragraphs per chapter (`?at=p12&chapter=8`), and are now `8:12`. The chapter is the number in
 * its heading. Null: not one of those links, or it names no chapter, and then a paragraph number says nothing.
 */
export function legacyParagraph(editionId: string, at: string | null, chapter: string | null): string | null {
  const paragraph = LEGACY_EDITIONS.has(editionId) && at ? LEGACY_PARAGRAPH.exec(at) : null;
  return paragraph && chapter && /^[A-Za-z0-9._-]{1,32}$/.test(chapter) ? `${chapter}:${paragraph[1]}` : null;
}

/** The address to open instead of an old paragraph link, or null when it already is a current one. */
export function currentReaderAddress(pathname: string, search: string): string | null {
  const [, head, work, edition, more] = pathname.split('/');
  if (head !== 'read' || !work || !edition || more) return null;
  const query = new URLSearchParams(search);
  const at = legacyParagraph(edition, query.get('at'), query.get('chapter'));
  if (!at) return null;
  query.set('at', at);
  query.delete('chapter');
  return `${pathname}?${query}`;
}

import { documentRoute, memoryHistory, parseRoute, routePath, type Route } from '../route';

const TABS = ['home', 'library', 'account'] as const;

test('every shell view has a path, and the path gives the same view back', () => {
  const routes: Route[] = [
    { name: 'tab', tab: 'library' },
    { name: 'tab', tab: 'library', find: '2 Samuel' },
    { name: 'collection', groupId: 'canon-book-9' },
    { name: 'work', workId: 'bk_henok-1-enoch' },
    { name: 'work', workId: 'bk_summa-theologiae', unit: 'I.2' },
    { name: 'work', workId: 'bk_summa-theologiae', unit: 'I', find: 'existence of God' },
    { name: 'read', workId: 'bk_henok-1-enoch', editionId: 'ed_v16-charles-1912', at: '1:9' },
    { name: 'read', workId: 'bk_summa-theologiae', editionId: 'ed_summa-theologiae-1920', at: null },
    { name: 'read', workId: 'bk_summa-theologiae', editionId: 'ed_summa-theologiae-1920', unit: 'I.2.3', at: 'I.2.3.4' },
    { name: 'document', kind: 'devotional', id: 'advent-09', at: null },
    { name: 'document', kind: 'learning', id: 'advent-09', at: '1:2' },
    { name: 'document', kind: 'lesson', id: 'foundation.1', at: null },
    { name: 'magicLink', token: 'abcdEFGH1234' },
    { name: 'setupPassword', token: 'abcdEFGH1234', email: 'reader@dev.test' },
  ];
  for (const r of routes) expect(parseRoute(routePath(r), TABS)).toEqual(r);
});

test('a phone link with a scheme opens the same view as the web path', () => {
  expect(parseRoute('seventhfromadam://read/bk_henok-1-enoch/ed_v16-charles-1912?at=1:9', TABS))
    .toEqual({ name: 'read', workId: 'bk_henok-1-enoch', editionId: 'ed_v16-charles-1912', at: '1:9' });
  expect(parseRoute('https://app.example.test/auth/magic-link/abcdEFGH1234', TABS)).toEqual({ name: 'magicLink', token: 'abcdEFGH1234' });
  expect(parseRoute('cte-aquinas://read-document/learning/advent-09?at=1%3A2', TABS))
    .toEqual(documentRoute({ kind: 'learning', id: 'advent-09', path: '1:2' }));
});

test('the root is the first tab; a tab the vertical does not have, or a malformed id, is not a route', () => {
  expect(parseRoute('/', TABS)).toEqual({ name: 'tab', tab: 'home' });
  expect(parseRoute('/courses', TABS)).toBeNull();
  expect(parseRoute('/works/Genesis', TABS)).toBeNull();
  expect(parseRoute('/collections/invalid%2Fid', TABS)).toBeNull();
  expect(parseRoute('/read/bk_x/ed_y?at=<script>', TABS)).toEqual({ name: 'read', workId: 'bk_x', editionId: 'ed_y', at: null });
  expect(parseRoute('/read-document/edition/advent-09', TABS)).toBeNull();
  expect(parseRoute('/read-document/lesson/foundation%2F1', TABS)).toBeNull();
  expect(parseRoute('/read-document/lesson/foundation.1?at=<script>', TABS))
    .toEqual(documentRoute({ kind: 'lesson', id: 'foundation.1', path: null }));
});

test('memory history: push, replace and back', () => {
  const h = memoryHistory('/home');
  h.push('/works/bk_x');
  h.replace('/works/bk_y');
  expect(h.stack()).toEqual(['/home', '/works/bk_y']);
  expect(h.back()).toBe(true);
  expect(h.current()).toBe('/home');
  expect(h.back()).toBe(false);
});

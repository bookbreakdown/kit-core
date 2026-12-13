import { ContentError, createContentClient, type RequestFn } from '../content';
import { parseNavigatorConfig } from '../consumer';
import { nodeForPlayback, nodeForRoute, routeForNode } from '../navigator/routes';
import { switchStorageKey } from '../navigator/switches';
import { parseContentTree, findNode, withLoadedNode, parseTreeNodeAnswer } from '@libraryofages/kit-core';
import { fixtureRequest } from './helpers';

/** Chunk 8: the `/toc` client, the `consumer.navigator` block, the switch keys and the tree ↔ route mapping. */
const EC_TOC = require('./fixtures/ec-toc.json');
const AQ_TOC = require('./fixtures/aq-toc.json');

describe('content client: toc', () => {
  test('reads the tree and a loaded node', async () => {
    const c = createContentClient(fixtureRequest({
      '/api/v1/content/toc': AQ_TOC,
      '/api/v1/content/toc?node=I.2': require('./fixtures/aq-toc-node-I.2.json'),
    }));
    const tree = await c.toc();
    expect(tree?.vertical).toBe('aquinas');
    expect(tree?.root.children?.[0].id).toBe('I');
    const node = await c.tocNode('I.2');
    expect(node.children?.map((a) => a.id)).toEqual(['I.2.1', 'I.2.2', 'I.2.3']);
  });

  test('a 404 means "no tree" (null), any other failure is an error', async () => {
    const notFound: RequestFn = async (path) => { throw Object.assign(new Error('Not found.'), { status: 404, path }); };
    await expect(createContentClient(notFound).toc()).resolves.toBeNull();
    const down: RequestFn = async (path) => { throw Object.assign(new Error('Server error'), { status: 500, path }); };
    await expect(createContentClient(down).toc()).rejects.toThrow('Server error');
  });

  test('a malformed tree is a readable ContentError; a bad node id is refused before any request', async () => {
    const asked: string[] = [];
    const c = createContentClient(fixtureRequest({ '/api/v1/content/toc': { vertical: 'x', root: { id: 'root', kind: 'shelf', title: 'x' } } }, asked));
    await expect(c.toc()).rejects.toThrow(ContentError);
    await expect(c.toc()).rejects.toThrow(/table of contents/);
    await expect(c.tocNode('../../api/user')).rejects.toThrow(ContentError);
    expect(asked).toEqual(['/api/v1/content/toc', '/api/v1/content/toc']);
  });
});

describe('consumer.navigator', () => {
  const ok = {
    enabled: true,
    title: 'The 81 books',
    switches: [
      { id: 'summaries', label: 'Skip summaries', skipsFlag: 'summary', default: false },
      { id: 'extended', label: 'Extended canon only', skipsFlag: 'shared66', includesFlag: 'extendedOnly', default: false },
    ],
    continuousPlay: true,
    readerPlayer: true,
    homeSections: ['continue', 'today', 'onlyIn', 'featuredExtended', 'listen', 'courses', 'browse'],
  };

  test('accepts the Ethiopian Bible and Aquinas blocks; absent is undefined', () => {
    const problems: string[] = [];
    expect(parseNavigatorConfig(ok, problems)).toEqual(ok);
    expect(parseNavigatorConfig({ enabled: true, switches: [], continuousPlay: true, readerPlayer: false,
      homeSections: ['dailyDevotional', 'dailyLearning', 'continue', 'courses', 'summaParts', 'archives'] }, problems)).toMatchObject({ switches: [] });
    expect(parseNavigatorConfig(undefined, problems)).toBeUndefined();
    expect(problems).toEqual([]);
  });

  test('Chunk 10: the Home copy block is parsed and checked', () => {
    const problems: string[] = [];
    const home = { title: 'The whole Ethiopian Bible.', onlyInTitle: 'Only in the Ethiopian Bible',
      extended: { title: 'Beyond the 66', summary: 'The books most Bibles leave out.', action: 'Start listening', resume: 'Resume listening' } };
    expect(parseNavigatorConfig({ ...ok, home }, problems)).toEqual({ ...ok, home });
    expect(problems).toEqual([]);
    parseNavigatorConfig({ ...ok, home: { title: '', extended: { title: 'Beyond the 66' }, hero: 'x' } }, problems);
    expect(problems).toEqual([
      'consumer.navigator.home.title: a non-empty string or absent',
      'consumer.navigator.home.extended.summary: a non-empty string',
      'consumer.navigator.home.extended.action: a non-empty string',
      'consumer.navigator.home.extended.resume: a non-empty string',
      'consumer.navigator.home.hero: not a Home setting',
    ]);
  });

  test.each([
    [{ ...ok, enabled: 'yes' }, 'consumer.navigator.enabled: true or false'],
    [{ ...ok, switches: undefined }, 'consumer.navigator.switches: a list (empty for none)'],
    [{ ...ok, switches: [{ ...ok.switches[0], default: undefined }] }, 'consumer.navigator.switches.0.default: true or false'],
    [{ ...ok, switches: [{ ...ok.switches[0], skipsFlag: '' }] }, 'consumer.navigator.switches.0.skipsFlag: a tree flag name'],
    [{ ...ok, switches: [ok.switches[0], ok.switches[0]] }, 'consumer.navigator.switches.1.id: "summaries" is listed twice'],
    [{ ...ok, homeSections: ['continue', 'hero'] }, 'consumer.navigator.homeSections: "hero" is not one of continue, today, onlyIn, featuredExtended, listen, courses, browse, dailyDevotional, dailyLearning, summaParts, archives'],
    [{ ...ok, homeSections: ['continue', 'continue'] }, 'consumer.navigator.homeSections: "continue" is listed twice'],
    [{ ...ok, chapters: true }, 'consumer.navigator.chapters: not a navigator setting'],
    ['on', 'consumer.navigator: an object'],
  ])('refuses a bad block (case %#)', (raw, problem) => {
    const problems: string[] = [];
    parseNavigatorConfig(raw, problems);
    expect(problems).toContain(problem);
  });

  test('switch keys: the existing skip-summaries key keeps its meaning; extended-only is new', () => {
    expect(switchStorageKey('ethiopiancanon', 'summaries')).toBe('ethiopiancanon:listening:skip-summaries');
    expect(switchStorageKey('ethiopiancanon', 'extended')).toBe('ethiopiancanon:listening:extended-only');
  });
});

describe('tree ↔ routes', () => {
  const ec = parseContentTree(EC_TOC);
  const aq = withLoadedNode(parseContentTree(AQ_TOC), parseTreeNodeAnswer(require('./fixtures/aq-toc-node-I.2.json')));

  test('an Ethiopian Bible item opens its edition at its anchor; a summary at its start', () => {
    expect(routeForNode(findNode(ec, 'ed_v1-brenton#6')!)).toEqual({ name: 'read', workId: 'bk_genesis', editionId: 'ed_v1-brenton', at: '6' });
    expect(routeForNode(findNode(ec, 'ed_v1-summary')!)).toEqual({ name: 'read', workId: 'bk_genesis', editionId: 'ed_v1-summary', at: null });
    expect(routeForNode(findNode(ec, 'ed_v23-brenton#esther-c')!)).toMatchObject({ editionId: 'ed_v23-brenton', at: '4:17:1' });
  });

  test('an Aquinas article opens the work with the article as the unit', () => {
    expect(routeForNode(findNode(aq, 'I.2.3')!)).toEqual({ name: 'read', workId: 'bk_summa-theologiae', editionId: 'ed_summa-theologiae-1920', at: null, unit: 'I.2.3' });
    expect(nodeForRoute(aq, { name: 'read', workId: 'bk_summa-theologiae', editionId: 'ed_summa-theologiae-1920', at: null, unit: 'I.2.3' })).toBe('I.2.3');
  });

  test('the reader route and the player name the node the menu opens at', () => {
    const read = (at: string | null, editionId = 'ed_v1-brenton') => nodeForRoute(ec, { name: 'read', workId: 'bk_genesis', editionId, at });
    expect(read('6:3')).toBe('ed_v1-brenton#6');
    expect(read('6')).toBe('ed_v1-brenton#6');
    expect(read(null)).toBe('ed_v1-brenton#1');
    expect(read(null, 'ed_v1-summary')).toBe('ed_v1-summary');
    expect(nodeForRoute(ec, { name: 'tab', tab: 'home' })).toBeNull();
    expect(nodeForPlayback(ec, 'ed_v1-brenton', 5)).toBe('ed_v1-brenton#6');
    expect(nodeForPlayback(ec, 'ed_v1-summary', 0)).toBe('ed_v1-summary');
  });
});

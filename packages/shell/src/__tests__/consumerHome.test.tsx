import { fireEventAsync, renderAsync, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { parseVerticalConfig } from '../config';
import { localZone } from '../content';
import { localDay } from '../aquinas/timeZone';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, memoryKv } from './helpers';

async function home(name: 'aquinas' | 'ethiopiancanon') {
  const dir = '../../../../apps/cte/verticals/' + name;
  const config = parseVerticalConfig({ ...require(dir + '/vertical.json'), theme: require(dir + '/theme.json') });
  const history = memoryHistory('/');
  const date = localDay(new Date());
  const daily = require('./fixtures/aq-daily.json');
  const host: ShellHost = {
    platform: 'web', appVersion: '1.0', kv: memoryKv(), history,
    engineFactory: () => new FakeEngine(), hostComponent: FakeHost,
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    fetch: fixtureFetch(name === 'ethiopiancanon' ? EC_ANSWERS : {
      ['/api/v1/content/daily?date=' + date + '&timezone=' + localZone()]: { ...daily, item: { ...daily.item, date } },
      '/api/v1/content/courses': require('./fixtures/aq-courses.json'),
    }),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, page: within(await view.findByTestId('consumer-home')) };
}

test.each(['learning', 'devotional'])('Aquinas orders the six sections and opens the %s tab', async kind => {
  const { view, history, page } = await home('aquinas');
  expect(page.getAllByTestId(/^home-section-/).map(node => node.props.testID.slice(13)))
    .toEqual(['strip', 'hero', 'courses', 'bible', 'upgrade', 'shelf']);
  expect(await page.findByText('The gift has a giver')).toBeTruthy();
  await fireEventAsync.press(page.getByTestId('today-' + kind));
  expect(history.current()).toBe('/daily?part=' + kind);
  expect(view.getByTestId('today-tab-' + kind).props.accessibilityState.selected).toBe(true);
  await view.unmountAsync();
});

test('Ethiopian Bible keeps its hero, map, featured course, shelf and upgrade', async () => {
  const { view, page } = await home('ethiopiancanon');
  expect(page.getAllByTestId(/^consumer-(hero|home-map|home-featured-course|home-upgrade)$/).map(node => node.props.testID))
    .toEqual(['consumer-hero', 'consumer-home-map', 'consumer-home-featured-course', 'consumer-home-upgrade']);
  expect(page.queryByTestId('consumer-home-today')).toBeNull();
  expect(page.queryByTestId('consumer-home-bible')).toBeNull();
  expect(view.queryByTestId('consumer-nav-daily')).toBeNull();
  await view.unmountAsync();
});

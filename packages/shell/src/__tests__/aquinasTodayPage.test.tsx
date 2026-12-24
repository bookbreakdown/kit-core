import { fireEventAsync, renderAsync, waitFor } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { dailyDateKey } from '@libraryofages/kit-core';
import { parseVerticalConfig } from '../config';
import { localZone } from '../content';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { FakeEngine, FakeHost, fixtureFetch, memoryKv } from './helpers';

const dir = '../../../../apps/cte/verticals/aquinas';
const config = parseVerticalConfig({ ...require(`${dir}/vertical.json`), theme: require(`${dir}/theme.json`) });
const fixture = require('./fixtures/aq-daily.json');
const today = dailyDateKey(new Date());
const first = '2026-06-17';
const next = '2026-06-18';
const priorMonth = '2026-05-06';
const api = '/api/v1/content';
const daily = (date: string) => `${api}/daily?date=${date}&timezone=${localZone()}`;
const answer = (date: string, changes = {}) => ({ ...fixture, item: { ...fixture.item, date, ...changes } });

async function boot(entry: string, answers: Record<string, unknown>, platform: ShellHost['platform'] = 'web', delay?: (url: string) => Promise<void> | undefined) {
  const history = memoryHistory(entry);
  const engine = new FakeEngine();
  const fetch = fixtureFetch({ [`${api}/daily/archive?through=${today}&timezone=${localZone()}`]: { dates: [] }, ...answers });
  const host: ShellHost = {
    platform, appVersion: '1.0', kv: memoryKv(),
    history, engineFactory: () => engine, hostComponent: FakeHost,
    fetch: async (input, init) => {
      await delay?.(String(input));
      return fetch(input, init);
    },
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { history, engine, view };
}

test('a daily deep link selects its tab and calendar days keep that selection', async () => {
  let releaseNext = () => {};
  const waiting = new Promise<void>(resolve => { releaseNext = resolve; });
  const { history, view } = await boot(`/daily?day=${first}&part=devotional`, {
    [daily(first)]: answer(first),
    [daily(next)]: answer(next, { devotional: { ...fixture.item.devotional, title: 'The next reflection' } }),
    [daily(priorMonth)]: answer(priorMonth, { devotional: { ...fixture.item.devotional, title: 'The earlier reflection' } }),
  }, 'web', url => url.endsWith(daily(next)) ? waiting : undefined);
  expect(await view.findByRole('tab', { name: 'Devotional', selected: true })).toBeTruthy();
  expect(await view.findByText('The gift has a giver')).toBeTruthy();
  await fireEventAsync.press(view.getByTestId(`today-week-${next}`));
  expect(history.current()).toBe(`/daily?day=${next}&part=devotional`);
  expect(view.getByText('Loading the readings…')).toBeTruthy();
  expect(view.queryByText('The gift has a giver')).toBeNull();
  releaseNext();
  expect(await view.findByText('The next reflection')).toBeTruthy();
  await fireEventAsync.press(view.getByTestId('today-month-toggle'));
  expect(view.getByTestId('today-month')).toBeTruthy();
  await fireEventAsync.press(view.getByRole('link', { name: 'Previous month' }));
  expect(history.current()).toBe(`/daily?day=${next}&part=devotional`);
  await fireEventAsync.press(view.getByTestId(`today-month-${priorMonth}`));
  expect(history.current()).toBe(`/daily?day=${priorMonth}&part=devotional`);
  expect(await view.findByText('The earlier reflection')).toBeTruthy();
  expect(view.getByTestId('today-month')).toBeTruthy();
  await fireEventAsync.press(view.getByRole('tab', { name: 'Learning' }));
  expect(history.current()).toBe(`/daily?day=${priorMonth}&part=learning`);
  expect(await view.findByText('What makes a proof a proof?')).toBeTruthy();
  await view.unmountAsync();
});

test('a missing reading has no Listen or Read buttons and the other tab still works', async () => {
  const { view } = await boot(`/daily?day=${first}`, { [daily(first)]: answer(first, { learning: undefined }) });
  expect(await view.findByText('Daily Learning is unavailable for this date.')).toBeTruthy();
  expect(view.queryByTestId('today-listen')).toBeNull();
  expect(view.queryByTestId('today-read')).toBeNull();
  await fireEventAsync.press(view.getByRole('tab', { name: 'Devotional' }));
  expect(await view.findByText('The gift has a giver')).toBeTruthy();
  await view.unmountAsync();
});

test('locked daily audio opens its offer without loading any audio', async () => {
  const { view, engine } = await boot(`/daily?day=${first}`, {
    [daily(first)]: answer(first, { learning: { ...fixture.item.learning, access: { state: 'locked', offerKey: 'catalogue:aquinas' } } }),
  }, 'ios');
  await fireEventAsync.press(await view.findByTestId('today-listen'));
  await waitFor(() => expect(view.getByTestId('shell-offer-catalogue:aquinas')).toBeTruthy());
  expect(engine.loads).toHaveLength(0);
  await view.unmountAsync();
});

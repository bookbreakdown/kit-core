import { fireEvent, renderAsync, waitFor } from '@testing-library/react-native';
import { dailyDateKey } from '@libraryofages/kit-core';
import { parseVerticalConfig, readerThemes } from '../config';
import { ContentError, createContentClient } from '../content';
import { ShellContext, type ShellContextValue } from '../context';
import { NativeDailyArchive } from '../NativeDailyArchive';
import { fixtureRequest } from './helpers';

const theme = readerThemes(parseVerticalConfig(require('./fixtures/aquinas.vertical.json'))).light;
const today = dailyDateKey(new Date());
const dailyPath = (date: string) => `/api/v1/content/daily?date=${date}`;
const archivePath = `/api/aq/archive?through=${today}`;

function dailyAnswer(date: string, key: string, learning = true) {
  return { item: {
    date, key, title: `Devotional ${key}`,
    document: { kind: 'devotional', id: key, revisionId: `devotional-${key}` },
    audio: null,
    ...(learning ? { learning: {
      title: `Lesson ${key}`, reader_path: `/read-document/learning/${key}`,
      revision_id: `learning-${key}`, access: { state: 'preview' },
    } } : {}),
  } };
}

test('shows today first, then newest published days in pages, with independent learning and devotional routes', async () => {
  const dates = Array.from({ length: 6 }, (_, day) => ({
    date: `2026-01-0${day + 1}`, date_label: `January ${day + 1}`, key: `AQD-000${day + 1}`,
  }));
  const calls: string[] = [];
  const content = createContentClient(fixtureRequest({
    [archivePath]: { data: { dates: [...dates, dates[0], { date: today, date_label: 'Today', key: 'advent-today' }] } },
    [dailyPath(today)]: dailyAnswer(today, 'advent-today'),
    ...Object.fromEntries(dates.map((date, index) => [dailyPath(date.date), dailyAnswer(date.date, date.key, index !== 4)])),
  }, calls));
  const onNavigate = jest.fn();
  const screen = (kind: 'learning' | 'devotional') => (
    <ShellContext.Provider value={{ content, theme } as ShellContextValue}>
      <NativeDailyArchive kind={kind} currentId="advent-today" onNavigate={onNavigate} />
    </ShellContext.Provider>
  );
  const view = await renderAsync(screen('learning'));

  await waitFor(() => expect(view.getAllByRole('link').map((link) => link.props.accessibilityLabel)).toEqual([
    'Today, Lesson advent-today', 'January 6, Lesson AQD-0006', 'January 4, Lesson AQD-0004',
    'January 3, Lesson AQD-0003', 'January 2, Lesson AQD-0002',
  ]));
  expect(view.getByRole('link', { selected: true })).toBeTruthy();
  expect(calls).not.toContain(dailyPath(dates[0].date));

  fireEvent.press(view.getByRole('button', { name: 'Show older days' }));
  const older = await view.findByRole('link', { name: 'January 1, Lesson AQD-0001' });
  fireEvent.press(older);
  expect(onNavigate).toHaveBeenLastCalledWith({ name: 'document', kind: 'learning', id: 'AQD-0001', at: null });
  expect(calls.filter((path) => path === dailyPath(dates[0].date))).toHaveLength(1);
  expect(view.queryByRole('button', { name: 'Show older days' })).toBeNull();

  await view.rerenderAsync(screen('devotional'));
  fireEvent.press(view.getByRole('link', { name: 'January 5, Devotional AQD-0005' }));
  expect(onNavigate).toHaveBeenLastCalledWith({ name: 'document', kind: 'devotional', id: 'AQD-0005', at: null });
  expect(calls.filter((path) => path === dailyPath(today))).toHaveLength(1);
});

test('rejects invalid archive dates in the server response', async () => {
  const content = createContentClient(fixtureRequest({ [archivePath]: { data: { dates: [
    { date: '2026-02-30', date_label: 'February 30', key: 'AQD-0001' },
  ] } } }));
  await expect(content.dailyArchive(today)).rejects.toThrow(ContentError);
});

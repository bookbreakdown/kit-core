import type { ReactNode } from 'react';
import { act, fireEvent, renderAsync } from '@testing-library/react-native';
import { AuthProvider, AuthUiProvider, createAuthClient, createTrustedDevice, guardedSession } from '@libraryofages/auth';
import { authConfig, parseVerticalConfig, readerThemes, type VerticalConfig } from '../config';
import { createContentClient, type WorkAnswer } from '../content';
import { ShellContext, type ShellContextValue } from '../context';
import { NativeCatalogueList } from '../NativeNavigationLists';
import { AQ_ANSWERS, EC_ANSWERS, fixtureRequest, memoryKv } from './helpers';

const EC = parseVerticalConfig(require('./fixtures/ec.vertical.json'));
const AQ = parseVerticalConfig(require('./fixtures/aquinas.vertical.json'));

function navigationWrapper(config: VerticalConfig, content: ShellContextValue['content']) {
  const kv = memoryKv();
  const client = createAuthClient({
    config: authConfig(config),
    session: guardedSession({ get: async () => null, set: async () => {}, clear: async () => {} }),
    trustedDevice: createTrustedDevice(kv),
  });
  const theme = readerThemes(config).light;
  const shell = { config, theme, content, route: { name: 'tab', tab: 'library' }, rememberOffers: jest.fn() } as unknown as ShellContextValue;
  return function Wrapper({ children }: { children: ReactNode }) {
    return <AuthProvider client={client} kv={kv} deviceName={async () => 'android:navigation-test'}>
      <AuthUiProvider client={client} theme={theme} platform="android">
        <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>
      </AuthUiProvider>
    </AuthProvider>;
  };
}

test('a Canon selection resolving after the drawer closes does not navigate', async () => {
  const content = createContentClient(fixtureRequest(EC_ANSWERS));
  const work = content.work;
  let finish: (() => void) | undefined;
  const response = new Promise<void>((resolve) => { finish = resolve; });
  content.work = jest.fn(async (id) => {
    await response;
    return work(id);
  });
  const onChoose = jest.fn();
  const view = await renderAsync(<NativeCatalogueList onChoose={onChoose} active />, { wrapper: navigationWrapper(EC, content) });
  fireEvent.press(await view.findByTestId('native-navigation-work-bk_genesis'));
  expect(content.work).toHaveBeenCalledWith('bk_genesis');
  await view.rerenderAsync(<NativeCatalogueList onChoose={onChoose} active={false} />);
  await act(async () => { finish?.(); });
  expect(onChoose).not.toHaveBeenCalled();
});

test('Summa exact article lookup uses only the matching question and verifies the article before navigation', async () => {
  const root = '/api/v1/content/works/bk_summa-theologiae';
  const work = (AQ_ANSWERS[root] as WorkAnswer).work;
  const calls: string[] = [];
  const content = createContentClient(fixtureRequest({
    ...AQ_ANSWERS,
    [root + '?unit=I.2']: {
      work,
      units: [{ path: 'I.2', title: 'The existence of God', children: [{ path: 'I.2.3', title: 'Whether God exists' }] }],
    },
  }, calls));
  const onChoose = jest.fn();
  const view = await renderAsync(<NativeCatalogueList onChoose={onChoose} />, { wrapper: navigationWrapper(AQ, content) });
  fireEvent.changeText(await view.findByTestId('native-navigation-search'), 'i.2.99');
  expect(await view.findByText('No article matches that reference.')).toBeTruthy();
  expect(onChoose).not.toHaveBeenCalled();
  fireEvent.changeText(view.getByTestId('native-navigation-search'), 'i.2.3');
  fireEvent.press(await view.findByTestId('native-navigation-article-I.2.3'));
  expect(calls.filter((path) => path.includes('?unit='))).toEqual([root + '?unit=I.2']);
  expect(onChoose).toHaveBeenCalledWith({
    name: 'read', workId: work.id, editionId: work.defaultEditionId, unit: 'I.2.3', at: null,
  });
});

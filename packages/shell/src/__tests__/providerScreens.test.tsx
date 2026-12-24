import { act, renderAsync } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { useProviderConfig } from '../../../../apps/cte/src/providerConfig';
import { verticalFromFiles } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { FakeEngine, FakeHost, fixtureFetch, memoryKv } from './helpers';

jest.mock('expo-web-browser', () => ({}));

const original = global.fetch;
afterEach(() => { global.fetch = original; jest.restoreAllMocks(); });

describe.each(['aquinas', 'ethiopiancanon'])('%s without config service', key => {
  const dir = '../../../../apps/cte/verticals/' + key;
  const base = verticalFromFiles(require(dir + '/vertical.json'), require(dir + '/theme.json'));
  test.each(['ios', 'android'] as const)('%s renders sign-in and account links until an explicit disable', async platform => {
    jest.replaceProperty(Platform, 'OS', platform);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    for (const signedIn of [false, true]) {
      const request = jest.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue({
        ok: true, json: async () => ({ data: { native_provider_sign_in: [] } }),
      });
      global.fetch = request;
      const host: ShellHost = {
        platform, appVersion: '1', kv: memoryKv(), history: memoryHistory('/account'),
        fetch: fixtureFetch({ '/api/user': { data: { id: 1, name: 'Fixture', email: 'reader@example.test' } } }),
        session: { get: async () => signedIn ? 'fixture' : null, set: async () => {}, clear: async () => {} },
        engineFactory: () => new FakeEngine(), hostComponent: FakeHost,
        downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }),
      };
      let retry: () => void;
      function Host() {
        const config = useProviderConfig(base, false);
        retry = config.retry;
        return <ShellApp config={base} host={{ ...host, authUi: { providerHandoff: config.adapter } }} />;
      }
      const view = await renderAsync(<Host />);
      const prefix = signedIn ? 'account-link-' : 'auth-';
      // The server refuses to link Google, so Account must not offer it.
      if (signedIn) expect(view.queryByTestId(prefix + 'google')).toBeNull();
      else expect(view.getByTestId(prefix + 'google')).toBeTruthy();
      expect(view.getByTestId(prefix + 'apple')).toBeTruthy();
      await act(async () => { retry(); });
      expect(view.queryByTestId(prefix + 'google')).toBeNull();
      expect(view.queryByTestId(prefix + 'apple')).toBeNull();
      expect(request).toHaveBeenCalledTimes(2);
      await view.unmountAsync();
    }
  });
});

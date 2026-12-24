import { act, render } from '@testing-library/react-native';
import App from '../../../../apps/cte/App';
import { ShellApp } from '../index';

jest.mock('expo-constants', () => ({ expoConfig: { extra: {
  verticalJson: JSON.stringify(require('../../../../apps/cte/verticals/ethiopiancanon/vertical.json')),
  themeJson: JSON.stringify(require('../../../../apps/cte/verticals/ethiopiancanon/theme.json')),
} } }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: ({ children }: any) => children, useSafeAreaInsets: () => ({}) }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-web-browser', () => ({}));
jest.mock('../../../../apps/cte/src/storeBilling', () => ({}));
jest.mock('../../../../apps/cte/src/storage', () => ({ fileKv: jest.fn(), fileSession: jest.fn() }));
jest.mock('../index', () => ({ ...jest.requireActual('../index'), ShellApp: jest.fn(() => null) }));

const original = global.fetch;
beforeEach(() => { jest.useFakeTimers(); jest.mocked(ShellApp).mockClear(); });
afterEach(() => { global.fetch = original; jest.useRealTimers(); jest.restoreAllMocks(); });
const buttons = () => jest.mocked(ShellApp).mock.calls.at(-1)?.[0].host.authUi?.providerHandoff?.providers ?? [];

test.each(['network', 'timeout', '503', 'invalid JSON', 'bad list'])('preserves both handoff buttons on %s', async failure => {
  global.fetch = jest.fn(async () => {
    if (failure === 'network') throw Error('private detail');
    if (failure === 'timeout') return new Promise(() => {});
    return { ok: failure !== '503', status: 503, json: async () => {
      if (failure === 'invalid JSON') throw SyntaxError();
      return { data: { native_provider_sign_in: ['apple', 42] } };
    } };
  }) as typeof fetch;
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  render(<App />);
  const first = buttons();
  await act(async () => { await jest.advanceTimersByTimeAsync(3501); });
  expect(global.fetch).toHaveBeenCalled();
  expect(buttons()).toEqual(['google', 'apple']);
  expect(first).toEqual(['google', 'apple']);
  expect(warn).toHaveBeenCalled();
  expect(JSON.stringify(warn.mock.calls)).not.toContain('private detail');
});

test.each([[[]], [['google']], [['apple']]])('server enables only %j', async list => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: { native_provider_sign_in: list } }) })) as typeof fetch;
  render(<App />);
  expect(buttons()).toHaveLength(2);
  await act(async () => {});
  expect(buttons()).toEqual(list);
});

test('backoff stops, foreground retries and unmount removes the listener', async () => {
  const { AppState } = require('react-native');
  let resume: (state: string) => void;
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, callback) => { resume = callback; return { remove }; });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const request = jest.fn().mockRejectedValue(Error());
  global.fetch = request;
  const view = render(<App />);
  await act(async () => { await jest.advanceTimersByTimeAsync(999); });
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => { await jest.advanceTimersByTimeAsync(60000); });
  expect(request).toHaveBeenCalledTimes(4);
  request.mockResolvedValue({ ok: true, json: async () => ({ data: { native_provider_sign_in: ['apple'] } }) });
  await act(async () => { resume('active'); });
  expect(buttons()).toEqual(['apple']);
  view.unmount();
  expect(remove).toHaveBeenCalled();
});

test('HTTPS falls back without invented IDs, then recovers from malformed and failed requests', async () => {
  const { Platform } = require('react-native');
  const { renderHook } = require('@testing-library/react-native');
  const { useProviderConfig } = require('../../../../apps/cte/src/providerConfig');
  const base = { key: 'aquinas', consumer: {}, content: { apiBase: '' }, auth: { google: null, apple: null } };
  const os = Platform.OS;
  const originalWindow = global.window;
  try {
    Platform.OS = 'web';
    global.window = { isSecureContext: true, location: { protocol: 'https:' }, addEventListener: jest.fn(), removeEventListener: jest.fn() } as any;
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    global.fetch = jest.fn().mockRejectedValueOnce(Error())
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: {} }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: {
        google: { web_client_id: 'fixture' }, apple: { service_id: 'fixture' },
      } }) });
    const view = renderHook(() => useProviderConfig(base, false));
    await act(async () => { await jest.advanceTimersByTimeAsync(1001); });
    expect(view.result.current.unavailable).toBe(true);
    expect(view.result.current.vertical).toBe(base);
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(view.result.current.unavailable).toBe(false);
    expect(view.result.current.vertical.auth).toMatchObject({ google: { webClientId: 'fixture' }, apple: { serviceId: 'fixture' } });
    view.unmount();
  } finally { Platform.OS = os; global.window = originalWindow; }
});

test('a timed-out transport cannot overwrite a later valid disable', async () => {
  let late: (response: unknown) => void;
  const answer = (providers: string[]) => ({ ok: true, json: async () => ({ data: { native_provider_sign_in: providers } }) });
  global.fetch = jest.fn().mockImplementationOnce(() => new Promise(resolve => { late = resolve; }))
    .mockResolvedValueOnce(answer([]));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  render(<App />);
  await act(async () => { await jest.advanceTimersByTimeAsync(4501); });
  expect(buttons()).toEqual([]);
  await act(async () => { late(answer(['google', 'apple'])); });
  expect(buttons()).toEqual([]);
});

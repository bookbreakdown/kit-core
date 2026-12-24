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

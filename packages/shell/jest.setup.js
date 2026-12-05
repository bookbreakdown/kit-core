// Native modules with no Jest implementation: tests inject a fake page host and a fake audio engine.
jest.mock('react-native-webview', () => {
  const React = require('react');
  return { WebView: React.forwardRef(() => null) };
});
jest.mock('react-native-track-player', () => ({
  __esModule: true,
  default: {},
  Event: {}, Capability: {}, AppKilledPlaybackBehavior: {}, State: {},
  setupPlayer: jest.fn(), registerPlaybackService: jest.fn(), addEventListener: jest.fn(() => ({ remove() {} })),
}));
// The downloads package's native modules (the shell wires downloads once); tests pass an IndexedDB storage.
require('fake-indexeddb/auto');
jest.mock('expo-file-system', () => ({ File: class {}, Directory: class {}, Paths: { document: {}, availableDiskSpace: 0 }, FileMode: {} }));
jest.mock('expo-crypto', () => ({ digest: jest.fn(), CryptoDigestAlgorithm: { SHA256: 'SHA-256' } }));
jest.mock('@react-native-community/netinfo', () => ({ fetch: jest.fn(async () => ({ type: 'wifi', isConnected: true })), addEventListener: jest.fn(() => () => {}) }));

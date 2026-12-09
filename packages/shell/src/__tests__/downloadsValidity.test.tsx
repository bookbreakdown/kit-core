import { render, waitFor } from '@testing-library/react-native';

/** A paid download's offline window is renewed from the server whenever the app is online, and re-applied offline. */
const mockCalls: string[] = [];
let mockOnline = true;
let mockStatus: 'restoring' | 'signed-in' | 'signed-out' = 'signed-in';
const mockItems = [{ key: 'a', hasVerifiedCopy: true }, { key: 'b', hasVerifiedCopy: false }];

jest.mock('@libraryofages/downloads', () => ({
  ...jest.requireActual('@libraryofages/downloads'),
  useDownloadsOptional: () => ({
    connection: { online: mockOnline, type: 'wifi' },
    items: () => mockItems,
    revalidate: async (key: string) => { mockCalls.push(`revalidate:${key}`); if (key === 'a' && !mockOnline) throw new Error('offline'); return true; },
    refreshValidity: async () => { mockCalls.push('refreshValidity'); },
  }),
}));
jest.mock('@libraryofages/auth', () => ({
  ...jest.requireActual('@libraryofages/auth'),
  useAuth: () => ({ status: mockStatus, user: mockStatus === 'signed-in' ? { id: 7 } : null }),
}));

import { DownloadsValidity } from '../ShellApp';

beforeEach(() => { mockCalls.length = 0; mockOnline = true; mockStatus = 'signed-in'; });

test('online: every verified download is renewed from a fresh manifest, then validity is re-applied', async () => {
  render(<DownloadsValidity />);
  await waitFor(() => expect(mockCalls).toEqual(['revalidate:a', 'refreshValidity']));
});

test('offline: nothing is fetched; the stored lease is re-applied so an expired one locks', async () => {
  mockOnline = false;
  render(<DownloadsValidity />);
  await waitFor(() => expect(mockCalls).toEqual(['refreshValidity']));
});

test('while the session is still restoring nothing runs', async () => {
  mockStatus = 'restoring';
  render(<DownloadsValidity />);
  await new Promise((r) => setTimeout(r, 20));
  expect(mockCalls).toEqual([]);
});

import type { LinkingOptions } from '@react-navigation/native';

export type RootStackParamList = {
  Home: undefined;
  ParserDemo: undefined;
  ReaderDemo: undefined;
  PlayerDemo: undefined;
  DownloadsDemo: undefined;
  AuthDemo: undefined;
  MagicLinkDemo: { token: string };
  PasswordSetupDemo: { token: string; email?: string };
};

export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['kitplayground://', 'http://localhost:4173', 'http://127.0.0.1:4173', 'http://127.0.0.1:4180'],
  config: {
    screens: {
      Home: '',
      ParserDemo: 'parser',
      ReaderDemo: 'reader',
      PlayerDemo: 'player',
      DownloadsDemo: 'downloads',
      AuthDemo: 'auth',
      MagicLinkDemo: 'auth/magic-link/:token',
      PasswordSetupDemo: 'auth/setup-password/:token',
    },
  },
};

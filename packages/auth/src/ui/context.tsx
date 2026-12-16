import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Theme } from '@libraryofages/kit-core';
import { useAuth } from '../AuthProvider';
import type { AuthClient } from '../client';
import { enabledProviders } from '../config';
import type { ProviderHandoffAdapter } from '../providerHandoff';
import { defaultCopy, type AuthCopy } from './copy';

/** Native Google: the host wraps its Google SDK (configured with this app's client ids) and returns the ID token. */
export interface GoogleNativeAdapter { signIn(): Promise<string> }
/** Native Apple (iOS): the host wraps `expo-apple-authentication`. `name` is only sent by Apple on the first sign-in. */
export interface AppleNativeAdapter { available: boolean; signIn(): Promise<{ identityToken: string; name?: string | null }> }

export interface AuthUiProps {
  client: AuthClient;
  /** The host's theme (kit-core `Theme`); the package has no colour values. */
  theme: Theme;
  copy?: Partial<AuthCopy>;
  /** Native sign-in SDKs live in the host (no native dependency in the kit). On the web the package loads Google's and Apple's scripts itself. */
  googleNative?: GoogleNativeAdapter | null;
  appleNative?: AppleNativeAdapter | null;
  providerHandoff?: ProviderHandoffAdapter;
  /**
   * Draws an authenticator QR: from an otpauth:// URL (password set-up) or the server's SVG (Account → Extra security),
   * e.g. with react-native-qrcode-svg / SvgXml. Without it the web shows the server's SVG and every platform shows the key as text.
   */
  renderQr?: (qr: { otpauthUrl: string } | { svg: string }) => ReactNode;
  /** Copies text (recovery codes). Default: the web clipboard, or nothing on native. */
  copyText?: (text: string) => Promise<void>;
  children: ReactNode;
}

export interface AuthUi extends Omit<AuthUiProps, 'children' | 'copy'> {
  copy: AuthCopy;
  colors: Required<Pick<Theme['colors'], 'background' | 'text' | 'muted' | 'accent' | 'surface' | 'border'>> & { onAccent: string; danger: string };
  /** Which provider buttons this platform may show: provider config complete AND a way to run it here. */
  buttons: { password: boolean; magicLink: boolean; google: boolean; apple: boolean };
}

const Ctx = createContext<AuthUi | null>(null);

export function resolveButtons(client: AuthClient, platform: string, google?: GoogleNativeAdapter | null, apple?: AppleNativeAdapter | null) {
  const on = enabledProviders(client.config.providers);
  const web = platform === 'web';
  return {
    password: on.password,
    magicLink: on.magicLink,
    google: on.google && (web || (!!google && (platform !== 'ios' || on.googleIos))),
    apple: on.apple && (web || (!!apple && apple.available)),
  };
}

/** Theme, words and native adapters for every auth screen below it. Mount inside `AuthProvider`. */
export function AuthUiProvider(props: AuthUiProps & { platform: string }) {
  const { client, theme, copy, googleNative, appleNative, providerHandoff, renderQr, copyText, platform, children } = props;
  const value = useMemo<AuthUi>(() => {
    const c = theme.colors;
    return {
      client, theme, googleNative, appleNative, providerHandoff, renderQr, copyText,
      copy: { ...defaultCopy(client.config.brand), ...(copy ?? {}) },
      colors: { background: c.background, text: c.text, muted: c.muted, accent: c.accent, surface: c.surface, border: c.border, onAccent: c.onAccent ?? c.background, danger: c.danger ?? c.accent },
      buttons: resolveButtons(client, platform, googleNative, appleNative),
    };
  }, [client, theme, copy, googleNative, appleNative, providerHandoff, renderQr, copyText, platform]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuthUi(): AuthUi {
  const v = useContext(Ctx);
  if (!v) throw new Error('Auth screens need AuthUiProvider (theme and copy from the host).');
  useAuth(); // and the session: fail fast outside AuthProvider too
  return v;
}

# @libraryofages/auth

The CTE account sign-in core (Sentio `cte-apps-auth-vertical`): one account at my.cleartexteditions.com,
signed in inside each app, with its screens for native and web (kit gate G1b). No brand copy and no colours: names and
sentences come from config and `AuthCopy`, colours from the host's theme.
Library of Ages keeps its own auth and does not use this package.

```ts
const session = guardedSession(secureStoreSession('cte:session', SecureStore)); // web: localStorageSession('cte:session')
const client = createAuthClient({
  config: { apiBase, app: 'ethiopiancanon', brand: { name, accountName },
            providers: { password: true, magicLink: true, google: null, apple: null }, twoFactor: { rememberDevice: true } },
  session, trustedDevice: createTrustedDevice(kv), headers: () => ({ 'X-App-Platform': Platform.OS, 'X-App-Version': version }),
});
<AuthProvider client={client} kv={kv} deviceName={deviceName} onIdentityChange={clearCaches}>…</AuthProvider>
```

- `useAuth()`: `signIn`, `signUp` (an existing email answers `returning`, "welcome back", never "email taken"),
  `sendMagicLink`/`verifyMagicLink`, `signInWithGoogle`, `restoreAccount`, `logout`, plus the challenge state.
- `useTwoFactorFlow()`: the second step without UI (default method, "try another way", resend, recovery codes).
- `enabledProviders(config.providers)`: a button shows only when its provider config is complete.

Screens (native + web): wrap them in `AuthUiProvider` (inside `AuthProvider`) with the host's theme and, on native, its SDK adapters.
```tsx
<AuthUiProvider client={client} theme={theme} platform={Platform.OS} googleNative={googleAdapter} appleNative={appleAdapter}
  renderQr={(qr) => 'svg' in qr ? <SvgXml xml={qr.svg} width={200} height={200} /> : <QRCode value={qr.otpauthUrl} size={180} />}>
  {signedIn ? <ManageAccount onRestorePurchases={restore} /> : <SignInFlow kv={kv} />}
</AuthUiProvider>
```
Routes the host maps: `/auth/magic-link/:token` → `MagicLinkLanding`, `/auth/setup-password/:token?email=` → `PasswordSetupScreen`.
Driven proof: `apps/playground/e2e/auth.spec.mjs` against a dev account API (never production).

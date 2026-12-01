# @libraryofages/auth

The CTE account sign-in core (Sentio `cte-apps-auth-vertical`): one account at my.cleartexteditions.com,
signed in inside each app. No screens yet (kit gate G1b) and no brand copy: names and sentences come from config.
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

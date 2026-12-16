import { useEffect, useState } from 'react';
import { authErrorMessage } from '../errors';
import { authorizeProviderHandoff, providerHandoffDetails } from '../providerHandoff';
import { AppleButton } from './AppleButton';
import { GoogleButton } from './GoogleButton';
import { useAuthUi } from './context';
import { Btn, ErrorLine, Stack, Txt } from './primitives';

/** A vertical's registered HTTPS page authorizes one request and returns control to the app. */
export function ProviderHandoffScreen({ id, onReturn }: { id: string; onReturn(code: string | null): void }) {
  const { client } = useAuthUi();
  const [details, setDetails] = useState<Awaited<ReturnType<typeof providerHandoffDetails>> | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    providerHandoffDetails(client, id).then((result) => {
      if (live) setDetails(result);
    }).catch((e: unknown) => {
      if (live) setError(authErrorMessage(e, client.labels));
    });
    return () => { live = false; };
  }, [client, id]);

  const finish = async (token: string, name?: string | null) => {
    if (busy) return;
    setError(null); setBusy(true);
    try {
      setCode(await authorizeProviderHandoff(client, id, token, name));
    } catch (e) { setError(authErrorMessage(e, client.labels)); }
    finally { setBusy(false); }
  };

  return <Stack testID="provider-handoff">
    <Txt variant="title">Sign in to {client.config.brand.name}</Txt>
    {code ? <>
      <Txt>Return to the app to finish signing in.</Txt>
      <Btn label="Return to the app" onPress={() => onReturn(code)} testID="provider-return" />
    </> : <>
      {details?.provider === 'google' ? <GoogleButton nonce={details.nonce} onToken={(token) => void finish(token)} onError={setError} busy={busy} /> : null}
      {details?.provider === 'apple' ? <AppleButton nonce={details.nonce} state={id} onToken={(token, name) => void finish(token, name)} onError={setError} busy={busy} /> : null}
      {!details && !error ? <Txt variant="muted">Preparing sign-in…</Txt> : null}
      <Btn label="Cancel and return to the app" variant="ghost" onPress={() => onReturn(null)} testID="provider-cancel" />
    </>}
    <ErrorLine error={error} testID="provider-error" />
  </Stack>;
}

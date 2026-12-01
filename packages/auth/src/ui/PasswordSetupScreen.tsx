import { useEffect, useState } from 'react';
import { useAuth } from '../AuthProvider';
import { authErrorMessage } from '../errors';
import type { AuthOutcome, PasswordSetupBegin } from '../types';
import { useAuthUi } from './context';
import { Btn, Card, ErrorLine, Field, Stack, Txt } from './primitives';

/**
 * The page a password link opens (`/auth/setup-password/:token?email=`). An account with an authenticator gives a
 * current code; one without scans the QR (drawn by the host's `renderQr`, or the key as text) and confirms a code.
 * The server decides both (`password-setup/verify`); this page shows what it was told.
 */
export function PasswordSetupScreen({ email, token, onDone }: { email: string; token: string; onDone(outcome: AuthOutcome['kind']): void }) {
  const auth = useAuth();
  const { client, copy, renderQr } = useAuthUi();
  const [begin, setBegin] = useState<PasswordSetupBegin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!email) { setError(copy.linkMissingEmail); return; }
    client.auth.passwordSetupVerify(email, token).then(setBegin, (e: unknown) => setError(authErrorMessage(e, client.labels)));
  }, [client, copy.linkMissingEmail, email, token]);

  const submit = async () => {
    if (!begin) return;
    setBusy(true); setError(null);
    try {
      const result = await client.auth.passwordSetupComplete({ email, token, password, totp_code: code.trim(),
        totp_secret: begin.totpEnrolled ? undefined : begin.totpSecret ?? undefined, device_name: await auth.deviceName() });
      const kind = await auth.applyAuthResult(result, email);
      onDone(kind === 'signed-in' ? 'session' : kind);
    } catch (e) { setError(authErrorMessage(e, client.labels)); } finally { setBusy(false); }
  };

  return (
    <Stack testID="password-setup">
      <Txt variant="title">{begin?.hasPassword ? copy.resetPassword : copy.setPassword}</Txt>
      {begin ? (<>
        <Txt variant="muted">{email}</Txt>
        <Field label={copy.newPassword} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" placeholder={copy.newPasswordPlaceholder} testID="setup-password" />
        {begin.totpEnrolled ? <Txt variant="muted">{copy.confirmWithApp}</Txt> : (
          <Card testID="setup-enrol">
            <Txt variant="heading">{copy.setUpTwoStep}</Txt>
            <Txt variant="muted">{copy.scanWithApp}</Txt>
            {begin.totpQrUrl && renderQr ? renderQr({ otpauthUrl: begin.totpQrUrl }) : null}
            {begin.totpSecret ? <Txt selectable testID="setup-secret">{copy.key(begin.totpSecret)}</Txt> : null}
          </Card>
        )}
        <Field label={copy.codeLabel} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" testID="setup-code" />
      </>) : null}
      <ErrorLine error={error} testID="setup-error" />
      {begin ? <Btn label={copy.savePassword} onPress={() => void submit()} loading={busy} disabled={password.length < 8 || code.trim().length !== 6} testID="setup-submit" /> : null}
    </Stack>
  );
}

import type { AuthResult, Challenge } from '../types';
import { useTwoFactorFlow } from '../twoFactor';
import type { KvLike } from '../types';
import { useAuthUi } from './context';
import { Btn, ErrorLine, Field, Stack, Txt } from './primitives';

/**
 * The second step of signing in on a new device, over `useTwoFactorFlow`: one field, big buttons, plain words.
 * Opens on the account's default method; "Try another way" lists the methods the API sent, with its labels.
 */
export function TwoFactorScreen({ token, challenge, deviceName, kv, onResult, onBack }: {
  token: string; challenge: Challenge; deviceName: string; kv: KvLike; onResult(result: AuthResult): Promise<void>; onBack(): void;
}) {
  const { client, copy } = useAuthUi();
  const f = useTwoFactorFlow({ client, token, challenge, deviceName, kv, onResult });

  if (f.screen === 'other') {
    return (
      <Stack testID="tf-other">
        <Txt variant="heading">{copy.tryAnotherWay}</Txt>
        {f.methods.map((m) => <Btn key={m.key} label={m.label} variant="secondary" onPress={() => void f.choose(m.key)} testID={`tf-method-${m.key}`} />)}
        <Btn label={copy.back} variant="ghost" onPress={f.backToDefault} testID="tf-back" />
      </Stack>
    );
  }
  if (f.screen === 'prefer-app') {
    return (
      <Stack testID="tf-prefer-app">
        <Txt>{copy.preferAppBody}</Txt>
        <Btn label={copy.continue} onPress={f.continueAfterPrefer} testID="tf-prefer-continue" />
      </Stack>
    );
  }
  const recovery = f.screen === 'recovery';
  const heading = f.screen === 'email' ? copy.codeSentTo(f.emailHint ?? copy.email.toLowerCase()) : f.screen === 'totp' ? copy.codeFromApp : copy.codeRecovery;
  return (
    <Stack testID={`tf-${f.screen}`}>
      <Txt testID="tf-heading">{heading}</Txt>
      {f.showTroubleEmail ? <Btn label={copy.troubleEmail} variant="secondary" onPress={() => void f.choose('email')} testID="tf-trouble-email" /> : null}
      <Field label={recovery ? copy.recoveryLabel : copy.codeLabel} value={f.code} onChangeText={f.setCode} autoFocus
        keyboardType={recovery ? 'default' : 'number-pad'} autoComplete="one-time-code" textContentType="oneTimeCode"
        maxLength={recovery ? 24 : 8} autoCapitalize={recovery ? 'characters' : 'none'} testID="tf-code" onSubmitEditing={() => { if (f.canSubmit) void f.submit(); }} />
      {f.info === 'sent' ? <Txt variant="info" testID="tf-info">{copy.resent}</Txt> : null}
      <ErrorLine error={f.error} testID="tf-error" />
      <Btn label={copy.continue} onPress={() => void f.submit()} loading={f.busy} disabled={!f.canSubmit} testID="tf-continue" />
      {f.screen === 'email' ? <Btn label={copy.resend} variant="ghost" onPress={() => void f.resend()} testID="tf-resend" /> : null}
      {f.screen === 'email' ? <Btn label={copy.preferApp} variant="ghost" onPress={f.preferApp} testID="tf-prefer-app-link" /> : null}
      {f.canTryAnotherWay ? <Btn label={copy.tryAnotherWay} variant="ghost" onPress={f.tryAnotherWay} testID="tf-other-link" /> : null}
      <Btn label={copy.back} variant="ghost" onPress={() => { void f.back(); onBack(); }} testID="tf-back" />
    </Stack>
  );
}

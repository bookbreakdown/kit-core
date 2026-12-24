import { useEffect, useMemo, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { ExternalProvider } from '@libraryofages/auth';
import type { VerticalConfig } from '@libraryofages/shell';
import { nativeProviderHandoff } from './providerHandoff';

const delays = [1000, 3000, 9000];

function clientId(value: unknown) {
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim()) throw Error();
  return value.trim();
}

function webConfig(base: VerticalConfig, data: { google: { web_client_id: unknown } | null; apple: { service_id: unknown } | null }, https: boolean): VerticalConfig {
  const google = clientId(data.google === null ? null : data.google.web_client_id);
  const apple = clientId(data.apple === null ? null : data.apple.service_id);
  return { ...base, auth: { ...base.auth,
    google: google ? { webClientId: google, iosClientId: null } : null,
    apple: https && apple ? { serviceId: apple } : null,
  } };
}

export function useProviderConfig(base: VerticalConfig | null, handoff: boolean, ask: typeof fetch = (...a) => fetch(...a)) {
  const web = Platform.OS === 'web';
  const browser = web && !!(base?.consumer || handoff) && typeof window !== 'undefined' && window.isSecureContext;
  const [vertical, setVertical] = useState(browser ? null : base);
  const [providers, setProviders] = useState<ExternalProvider[]>(base?.auth.nativeProviders ?? []);
  const [unavailable, setUnavailable] = useState(false);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    if (!base || (web && !browser)) return;
    let stopped = false;
    let active: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failed = false;

    function load(config: VerticalConfig, attempt = 0) {
      if (stopped || active) return;
      clearTimeout(timer);
      const controller = active = new AbortController();
      // Some native transports ignore abort. Settle the attempt here and discard late replies.
      timer = setTimeout(() => { controller.abort(); fail('timeout'); }, 3500);
      function fail(reason: string) {
        if (stopped || active !== controller) return;
        clearTimeout(timer);
        active = undefined;
        failed = true;
        console.warn('[provider-config]', config.key, Platform.OS, attempt + 1, reason);
        if (browser) {
          setVertical(previous => previous ?? config);
          setUnavailable(true);
        }
        if (attempt < delays.length) timer = setTimeout(() => load(config, attempt + 1), delays[attempt]);
      }
      async function request() {
        let reason = 'network';
        try {
          const response = await ask(`${config.content.apiBase}/api/app/config`, {
            headers: { 'X-App': config.key, 'X-App-Platform': Platform.OS, Accept: 'application/json' },
            signal: controller.signal,
          });
          if (stopped || active !== controller) return;
          if (!response.ok) return fail(`HTTP ${response.status}`);
          reason = 'invalid JSON';
          const { data } = await response.json();
          if (stopped || active !== controller) return;
          reason = 'invalid provider config';
          if (browser) {
            setVertical(webConfig(config, data, window.location.protocol === 'https:'));
            setUnavailable(false);
          } else {
            const list = data?.native_provider_sign_in;
            if (!Array.isArray(list) || list.some(p => p !== 'google' && p !== 'apple')
              || new Set(list).size !== list.length) return fail(reason);
            // Bundled values are startup defaults. A valid response remains authoritative for every vertical.
            setProviders(list);
          }
          failed = false;
          active = undefined;
          clearTimeout(timer);
        } catch { fail(reason); }
      }
      void request();
    }

    const resume = () => { if (failed) load(base); };
    const sub = AppState.addEventListener('change', state => { if (state === 'active') resume(); });
    if (browser) window.addEventListener('online', resume);
    load(base);
    return () => {
      stopped = true;
      sub.remove();
      if (browser) window.removeEventListener('online', resume);
      clearTimeout(timer);
      active?.abort();
    };
  }, [base, browser, web, revision]);

  const adapter = useMemo(() => !web && base && providers.length ? nativeProviderHandoff(base.identity.scheme, providers) : undefined,
    [base, providers, web]);
  return { vertical, adapter, unavailable, retry: () => refresh(n => n + 1) };
}

import { dailyDateKey } from '@libraryofages/kit-core';

// A running Hermes VM can keep the zone it started in. Read the native calendar
// again on resume, and use that same IANA zone for dated access requests.
let currentZone: (() => string | null | undefined) | undefined;
export function setDeviceTimeZoneProvider(provider?: typeof currentZone) {
  currentZone = provider;
}
export function deviceTimeZone(): string {
  return currentZone?.() || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
export function localDay(now: Date): string {
  return dailyDateKey(now, deviceTimeZone());
}

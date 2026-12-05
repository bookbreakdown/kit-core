import { checkAgreedConfiguration, CAPABILITIES, AGREED } from '../standards';
import { FEATURES } from '../config';

/**
 * The agreed-configuration check (STANDARDS.md "Capabilities versus configuration"): every capability stated, every
 * "off" agreed (standard) or not applicable (content), every scope stated and its non-default value agreed.
 */
const all = Object.fromEntries(FEATURES.map((f) => [f, true])) as Record<string, boolean>;
const cte = { accountScope: 'cte', progressStore: 'cte' };
const vertical = (over: Record<string, unknown> = {}) => ({ key: 'newapp', features: { ...all }, scopes: { ...cte }, ...over });

test('the register covers exactly the shell features and mirrors STANDARDS.md (LOA annotations off, own account and progress scopes)', () => {
  expect(Object.keys(CAPABILITIES).sort()).toEqual([...FEATURES].sort());
  expect(AGREED.map((r) => [r.app, r.setting, r.value])).toEqual([
    ['loa', 'capabilities.annotations', false], ['loa', 'scopes.accountScope', 'loa'], ['loa', 'scopes.progressStore', 'loa'],
  ]);
  for (const r of AGREED) { expect(r.approved.trim()).not.toBe(''); expect(r.reason.trim()).not.toBe(''); }
});

test('everything on, stated, in the CTE scope passes', () => {
  expect(checkAgreedConfiguration(vertical())).toEqual([]);
});

test('a missing capability or scope fails', () => {
  const { readAlong, ...rest } = all;
  void readAlong;
  expect(checkAgreedConfiguration(vertical({ features: rest }))).toEqual(['features.readAlong: not stated (true or false)']);
  expect(checkAgreedConfiguration(vertical({ scopes: { accountScope: 'cte' } }))).toEqual(['scopes.progressStore: not stated (one of cte, loa)']);
});

test('the deliberate failing case: an unagreed off fails; the same off agreed for LOA passes', () => {
  expect(checkAgreedConfiguration(vertical({ features: { ...all, annotations: false } })))
    .toEqual(['features.annotations: off with no agreed row (STANDARDS.md agreed configuration)']);
  expect(checkAgreedConfiguration({ key: 'loa', features: { ...all, annotations: false }, scopes: { accountScope: 'loa', progressStore: 'loa' } })).toEqual([]);
  expect(checkAgreedConfiguration(vertical({ scopes: { accountScope: 'loa', progressStore: 'cte' } })))
    .toEqual(["scopes.accountScope: 'loa' is not the default 'cte' and has no agreed row"]);
});

test('a content capability is off only with its not-applicable reason; a standard one never is', () => {
  expect(checkAgreedConfiguration(vertical({ features: { ...all, daily: false } })))
    .toEqual(['features.daily: off with no notApplicable reason (it is on for every app that has the content)']);
  expect(checkAgreedConfiguration(vertical({ features: { ...all, daily: false }, notApplicable: { daily: 'No daily reading.' } }))).toEqual([]);
  expect(checkAgreedConfiguration(vertical({ features: { ...all, downloads: false }, notApplicable: { downloads: 'web only' } }))).toEqual([
    'features.downloads: off with no agreed row (STANDARDS.md agreed configuration)',
    'notApplicable.downloads: a standard capability is never not-applicable; off needs an agreed row',
  ]);
  expect(checkAgreedConfiguration(vertical({ notApplicable: { daily: 'stale' } }))).toEqual(['notApplicable.daily: given, but the capability is on']);
});

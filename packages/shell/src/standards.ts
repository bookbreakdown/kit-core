import register from './standards.json';
import { FEATURES, type Feature } from './config';

/**
 * Product standards for a vertical's configuration (commandcenter STANDARDS.md, "Capabilities versus configuration";
 * owner 2026-12-05). Every shared capability is built into the shared components; a vertical states each one on or
 * off, and names its identity and data scopes. An "off" is valid only when agreed:
 *  - a `standard` capability: a row in the register's `agreed` table (owner-approved, dated);
 *  - a `content` capability (verseNumbers, editions, courses, daily): the vertical's own `notApplicable` reason (it has
 *    no content of that kind).
 * A scope other than the default (the CTE account and progress store) needs an agreed row too.
 *
 * The register (standards.json) mirrors the server's config/standards.php in openshelf. This is a check, not the boot
 * validator: parseVerticalConfig keeps failing fast on shape; this lists policy problems for the test lane, so a new
 * unagreed "off" fails the kit's tests before any build ships it.
 */

export type CapabilityKind = 'standard' | 'content';
export const CAPABILITIES = register.capabilities as Record<Feature, CapabilityKind>;
export const SCOPES = register.scopes as Record<string, { default: string; values: string[] }>;
export interface AgreedRow { app: string; setting: string; value: boolean | string; approved: string; reason: string }
export const AGREED = register.agreed as AgreedRow[];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Problems with a vertical.json against the agreed configuration; [] when it meets it. */
export function checkAgreedConfiguration(vertical: unknown, agreed: AgreedRow[] = AGREED): string[] {
  const problems: string[] = [];
  const v = isObj(vertical) ? vertical : {};
  const key = typeof v.key === 'string' ? v.key : '(no key)';
  const features = isObj(v.features) ? v.features : {};
  const na = isObj(v.notApplicable) ? v.notApplicable : {};
  const scopes = isObj(v.scopes) ? v.scopes : {};
  const isAgreed = (setting: string, value: boolean | string) => agreed.some((r) => r.app === key && r.setting === setting && r.value === value);

  for (const cap of Object.keys(CAPABILITIES) as Feature[]) {
    const on = features[cap];
    if (typeof on !== 'boolean') { problems.push(`features.${cap}: not stated (true or false)`); continue; }
    if (on) {
      if (na[cap] !== undefined) problems.push(`notApplicable.${cap}: given, but the capability is on`);
      continue;
    }
    if (CAPABILITIES[cap] === 'standard') {
      if (!isAgreed(`capabilities.${cap}`, false)) problems.push(`features.${cap}: off with no agreed row (STANDARDS.md agreed configuration)`);
    } else if (!(typeof na[cap] === 'string' && (na[cap] as string).trim() !== '') && !isAgreed(`capabilities.${cap}`, false)) {
      problems.push(`features.${cap}: off with no notApplicable reason (it is on for every app that has the content)`);
    }
  }
  for (const cap of Object.keys(na)) {
    if (CAPABILITIES[cap as Feature] === 'standard') problems.push(`notApplicable.${cap}: a standard capability is never not-applicable; off needs an agreed row`);
    else if (!(FEATURES as readonly string[]).includes(cap)) problems.push(`notApplicable.${cap}: not a shell feature`);
  }
  for (const [scope, rule] of Object.entries(SCOPES)) {
    const value = scopes[scope];
    if (typeof value !== 'string' || !rule.values.includes(value)) { problems.push(`scopes.${scope}: not stated (one of ${rule.values.join(', ')})`); continue; }
    if (value !== rule.default && !isAgreed(`scopes.${scope}`, value)) problems.push(`scopes.${scope}: '${value}' is not the default '${rule.default}' and has no agreed row`);
  }
  return problems;
}

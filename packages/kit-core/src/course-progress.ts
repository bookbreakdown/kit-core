import type { SyncRecord } from './progress-sync';

export interface CourseModuleActivity { completed: boolean }

/** A module's stable document ID, scoped to its course. */
export function courseModuleId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z0-9-]{1,64}\.[1-9][0-9]{0,2}$/.test(id);
}

export type CourseActivity = ReadonlyMap<string, { completed: boolean; updatedAt: number }>;

export function courseActivity(modules: SyncRecord<'course'>[], places: SyncRecord<'reading'>[]): CourseActivity {
  const activity = new Map<string, { completed: boolean; updatedAt: number }>();
  // Places saved before course progress existed still count as a visit.
  for (const { key, value, updatedAt } of places) {
    const id = key.startsWith('lesson:') ? key.slice(7) : null;
    if (value && courseModuleId(id)) activity.set(id, { completed: false, updatedAt });
  }
  for (const { key, value, updatedAt } of modules) {
    if (value) activity.set(key, { completed: value.completed, updatedAt: Math.max(updatedAt, activity.get(key)?.updatedAt ?? 0) });
  }
  return activity;
}

export function courseProgress<T extends { id: string }>(modules: readonly T[], activity: CourseActivity) {
  const completed = new Set<string>();
  let first: T | null = null;
  let latest: { module: T; time: number } | null = null;
  for (const module of modules) {
    const record = activity.get(module.id);
    if (record?.completed) {
      completed.add(module.id);
      continue;
    }
    first ??= module;
    if (record && (latest === null || record.updatedAt > latest.time)) latest = { module, time: record.updatedAt };
  }
  const current = latest?.module ?? first;
  return {
    current,
    ordinal: current ? modules.indexOf(current) + 1 : modules.length,
    total: modules.length,
    completed,
    started: completed.size > 0 || latest !== null,
  };
}

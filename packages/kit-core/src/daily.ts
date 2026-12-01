/**
 * Daily content (one-app G3d): the item of the day for a vertical's "Today" section (the Aquinas devotional calendar, a
 * daily Enoch reading). Pure functions, no DOM, no dependencies.
 *
 * The server picks the item for a calendar day (season, feast, day of the year); the client never computes that. It asks
 * for its own calendar day — the reader's local date, `dailyDateKey` — and shows what comes back. The item points at a
 * readable document (`document`) the reader opens, and may carry a recording with the server's access verdict and timing.
 */
import { isAnchorPath } from './anchors';
import { contentTrack, parseContentAudio } from './courses';
import type { DailyItem, Track } from './types';

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** True for a real calendar day written "YYYY-MM-DD" (2026-02-30 is not). */
export function isDateKey(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = v.match(DATE_KEY);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The calendar day of `now` for the reader, "YYYY-MM-DD": in `timeZone` (an IANA name) when given, else the device's
 * local time. 23:30 in New York on 30 November is still 30 November there, though it is 1 December in UTC.
 */
export function dailyDateKey(now: Date, timeZone?: string | null): string {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new RangeError('dailyDateKey: invalid date');
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
      const get = (t: string) => parts.find((p) => p.type === t)?.value;
      const key = `${get('year')}-${get('month')}-${get('day')}`;
      if (isDateKey(key)) return key;
    } catch {
      // An unknown zone (or an engine without time-zone data) falls back to the device's local day.
    }
  }
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A daily item as received, checked field by field; null when it cannot be shown safely. A bad recording is dropped. */
export function parseDailyItem(raw: unknown): DailyItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const doc = r.document as Record<string, unknown> | null | undefined;
  if (!isDateKey(r.date) || !str(r.key) || typeof r.title !== 'string' || !doc || !str(doc.kind) || !str(doc.id)) return null;
  const item: DailyItem = {
    date: r.date, key: r.key, title: r.title,
    document: { kind: doc.kind, id: doc.id, path: isAnchorPath(doc.path) ? doc.path : null, revisionId: str(doc.revisionId) ? doc.revisionId : null },
    audio: r.audio ? parseContentAudio(r.audio) : null,
  };
  // A recording the server sent without an access verdict stays closed (fail closed), never plays ungated.
  if (item.audio && !item.audio.access) item.audio.access = { state: 'locked' };
  if (typeof r.dateLabel === 'string') item.dateLabel = r.dateLabel;
  if (typeof r.eyebrow === 'string') item.eyebrow = r.eyebrow;
  const o = r.occasion as Record<string, unknown> | null | undefined;
  if (o && str(o.key) && typeof o.label === 'string') item.occasion = { key: o.key, label: o.label };
  const s = r.source as Record<string, unknown> | null | undefined;
  if (s && typeof s.reference === 'string') {
    const t = s.target as Record<string, unknown> | null | undefined;
    item.source = { reference: s.reference, target: t && isAnchorPath(t.path) ? { workId: str(t.workId) ? t.workId : null, path: t.path } : null };
  }
  return item;
}

/** The item for `date` from a list the host holds (a downloaded month, a cache), or null. */
export function dailyFor(items: DailyItem[], date: string): DailyItem | null {
  return items.find((i) => i.date === date) ?? null;
}

/** The item's recording as a player track (`daily:<date>:<key>`), or null when it has none. */
export function dailyTrack(item: DailyItem): Track | null {
  return item.audio ? contentTrack(`daily:${item.date}:${item.key}`, 0, item.title, item.audio) : null;
}

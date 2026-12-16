import { calendarDays } from './calendar.generated';

export type LiturgicalObservance = {
  name: string;
  season: string;
  color: string;
};

/** Roman Rite, United States proper calendar, with the Ascension on Sunday. */
export function observance(iso: string): LiturgicalObservance | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;

  const day = calendarDays[iso];
  if (!day) return null;

  const [name, season, color] = day;
  return { name, season, color };
}

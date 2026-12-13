export type DayHours = { closed: boolean; open: string; close: string };
export type Hours = Record<'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat', DayHours>;
export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h % 24) * 60 + (m || 0);
};

export function localParts(date: Date, tz: string): { day: (typeof DAYS)[number]; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const day = get('weekday').toLowerCase().slice(0, 3) as (typeof DAYS)[number];
  return { day, minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
}

/** Is the restaurant open at `date` according to weekly hours (supports overnight ranges)? */
export function isWithinHours(hours: Hours, tz: string, date: Date): boolean {
  const { day, minutes } = localParts(date, tz);
  const today = hours[day];
  if (today && !today.closed) {
    const o = toMin(today.open);
    const c = toMin(today.close);
    if (c > o && minutes >= o && minutes < c) return true;
    if (c <= o && minutes >= o) return true;
  }
  const prev = hours[DAYS[(DAYS.indexOf(day) + 6) % 7]];
  if (prev && !prev.closed) {
    const o = toMin(prev.open);
    const c = toMin(prev.close);
    if (c <= o && minutes < c) return true;
  }
  return false;
}

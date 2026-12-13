import { createHash, randomInt } from 'crypto';

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function genOrderCode(): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `WH-${s}`;
}

export function normalizeCode(code: string): string {
  return (code || '').trim().toUpperCase();
}

/** Returns E.164 (+2348012345678) or null if the number is not plausible. */
export function normalizePhone(raw: string, cc = process.env.DEFAULT_COUNTRY_CODE || '234'): string | null {
  if (!raw) return null;
  let s = raw.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  let digits: string;
  if (s.startsWith('+')) digits = s.slice(1);
  else if (s.startsWith('0')) digits = cc + s.slice(1);
  else if (s.startsWith(cc) && s.length >= cc.length + 9) digits = s;
  else digits = cc + s;
  if (!/^\d{10,15}$/.test(digits)) return null;
  return '+' + digits;
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'item'
  );
}

export const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

export const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60000);

/** YYYY-MM-DD in a time zone */
export function dayKey(d: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

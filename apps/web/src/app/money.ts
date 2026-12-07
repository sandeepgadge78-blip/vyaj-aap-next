import {calendarDay, parseRate, parseRupees} from '@vyaj/finance/core.js';

const istDateFmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

export function todayIst(): string {
  return istDateFmt.format(new Date());
}

export function currentYmIst(): string {
  return todayIst().slice(0, 7);
}

export function validCalendarDate(date: string): string {
  calendarDay(date);
  return date;
}

export function parseRupeesStrict(raw: string): bigint {
  const cleaned = raw.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) throw new RangeError('EMPTY_AMOUNT');
  return parseRupees(cleaned);
}

export function parseRateStrict(raw: string): bigint {
  const cleaned = raw.trim();
  if (!cleaned) throw new RangeError('EMPTY_RATE');
  return parseRate(cleaned);
}

// 100% BigInt पैशांवरून ₹ फॉरमॅटिंग; float वापरत नाही.
export function formatInr(paise: bigint, masked = false): string {
  if (masked) return '₹•••••';
  const sign = paise < 0n ? '-' : '';
  const abs = paise < 0n ? -paise : paise;
  const whole = abs / 100n;
  const frac = String(abs % 100n).padStart(2, '0');
  const s = whole.toString();
  const formatted = s.length <= 3
    ? s
    : s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3);
  return `${sign}₹${formatted}.${frac}`;
}

export function safeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return `${prefix}_${rand}`;
}

export function matchesMarathiSearch(query: string, fields: string[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some(f => f.toLowerCase().includes(q));
}

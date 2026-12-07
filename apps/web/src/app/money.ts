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

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const parts = iso.split('-').map(Number);
  const y = parts[0] || 2026;
  const m = parts[1] || 1;
  const d = parts[2] || 1;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function shiftYm(ym: string, deltaMonths: number): string {
  const parts = ym.split('-').map(Number);
  const y = parts[0] || 2026;
  const m = parts[1] || 1;
  const total = y * 12 + (m - 1) + deltaMonths;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
}

export function normalizeMarathiDigits(text: string): string {
  const map: Record<string, string> = {'०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9'};
  return text.replace(/[०-९]/g, ch => map[ch] ?? ch);
}

export function matchesMarathiSearch(query: string, fields: string[]): boolean {
  const q = normalizeMarathiDigits(query).trim().toLowerCase();
  if (!q) return true;
  return fields.some(f => normalizeMarathiDigits(f).toLowerCase().includes(q));
}

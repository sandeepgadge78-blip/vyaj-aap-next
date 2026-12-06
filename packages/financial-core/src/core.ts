// सर्व आर्थिक मूल्ये integer paise मध्ये; Number वापरून पैशांचे गणित नाही.
const LIMIT = 10n ** 24n - 1n;
const RATE_LIMIT = 10n ** 10n;
export function money(value: bigint): bigint {
  if (typeof value !== 'bigint' || value < -LIMIT || value > LIMIT) throw new RangeError('MONEY_RANGE');
  return value;
}
export function parseRupees(text: string): bigint {
  if (typeof text !== 'string' || !/^-?(?:0|[1-9][0-9]{0,21})(?:\.[0-9]{1,2})?$/.test(text)) throw new RangeError('MONEY_FORMAT');
  const negative = text.startsWith('-');
  const [whole = '', fraction = ''] = (negative ? text.slice(1) : text).split('.');
  const value = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return money(negative ? -value : value);
}
export function encodePaise(value: bigint): string { return money(value).toString(); }
export function decodePaise(text: string): bigint {
  if (typeof text !== 'string' || !/^(?:0|-?[1-9][0-9]{0,23})$/.test(text)) throw new RangeError('PAISE_FORMAT');
  return money(BigInt(text));
}
export function roundHalfUp(n: bigint, d: bigint): bigint {
  if (typeof n !== 'bigint' || typeof d !== 'bigint' || d <= 0n) throw new RangeError('DIVISION');
  const a = n < 0n ? -n : n;
  const rounded = (2n * a + d) / (2n * d);
  return n < 0n ? -rounded : rounded;
}
// दर: 1% = 10000 units; चार दशांशांपेक्षा जास्त दर नाकारला जातो.
export function parseRate(text: string): bigint {
  if (typeof text !== 'string' || !/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,4})?$/.test(text)) throw new RangeError('RATE_FORMAT');
  const [whole = '', fraction = ''] = text.split('.');
  const rate = BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
  if (rate > RATE_LIMIT) throw new RangeError('RATE_RANGE');
  return rate;
}
export type Period = 'monthly' | 'daily' | 'yearly';
// मासिक कालावधीसाठी पूर्ण महिने; daily/yearly साठी वास्तविक दिवस.
export function simpleInterest(principal: bigint, rate: bigint, period: Period, count: number): bigint {
  if (money(principal) < 0n || typeof rate !== 'bigint' || rate < 0n || rate > RATE_LIMIT || !Number.isSafeInteger(count) || count < 0 || count > 110000) throw new RangeError('INTEREST_INPUT');
  if (period !== 'monthly' && period !== 'daily' && period !== 'yearly') throw new RangeError('PERIOD');
  return money(roundHalfUp(principal * rate * BigInt(count), period === 'yearly' ? 365000000n : 1000000n));
}
export function calendarDay(iso: string): number {
  if (typeof iso !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(iso)) throw new RangeError('DATE_FORMAT');
  const y = Number(iso.slice(0,4)), m = Number(iso.slice(5,7)), d = Number(iso.slice(8));
  if (y < 1900 || y > 2199 || m < 1 || m > 12 || d < 1 || d > 31) throw new RangeError('DATE_RANGE');
  const ms = Date.UTC(y,m-1,d);
  if (new Date(ms).toISOString().slice(0,10) !== iso) throw new RangeError('DATE_RANGE');
  return ms / 86400000;
}
export function daysBetween(start: string, end: string): number {
  const days = calendarDay(end) - calendarDay(start);
  if (days < 0) throw new RangeError('DATE_ORDER');
  return days;
}
export type Posting = Readonly<{account:string; debit:bigint; credit:bigint}>;
export type Entry = Readonly<{id:string; date:string; postings:readonly Posting[]}>;
function identifier(value:string): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(value)) throw new RangeError('IDENTIFIER');
  return value;
}
function checkedEntry(input:Entry): Entry {
  const id = identifier(input.id), date = input.date;
  calendarDay(date);
  if (!Array.isArray(input.postings) || input.postings.length < 2 || input.postings.length > 32) throw new RangeError('POSTING_COUNT');
  const seen = new Set<string>();
  let debit = 0n, credit = 0n;
  const postings = Array.from(input.postings, (p:Posting) => {
    const account = identifier(p.account), d = money(p.debit), c = money(p.credit);
    if (seen.has(account) || d < 0n || c < 0n || (d === 0n) === (c === 0n)) throw new RangeError('POSTING_INVALID');
    seen.add(account); debit += d; credit += c;
    return Object.freeze({account,debit:d,credit:c});
  }).sort((a,b)=>a.account < b.account ? -1 : a.account > b.account ? 1 : 0);
  if (money(debit) !== money(credit)) throw new RangeError('UNBALANCED');
  return Object.freeze({id,date,postings:Object.freeze(postings)});
}
function signature(e:Entry):string {
  return JSON.stringify([e.date,e.postings.map(p=>[p.account,encodePaise(p.debit),encodePaise(p.credit)])]);
}
// फक्त स्थानिक synchronous reference journal; database transaction किंवा Auth नाही.
export class Journal {
  #entries = new Map<string,Entry>();
  #closed = new Set<string>();
  #balances = new Map<string,bigint>();
  #revision = 0n;
  get revision():bigint { return this.#revision; }
  entries():readonly Entry[] { return Object.freeze([...this.#entries.values()]); }
  balance(account:string):bigint { return this.#balances.get(identifier(account)) ?? 0n; }
  #checkRevision(expected:bigint):void { if (expected !== this.#revision) throw new Error('VERSION_CONFLICT'); }
  closeMonth(ym:string,expected:bigint):void {
    if (typeof ym !== 'string' || !/^[0-9]{4}-[0-9]{2}$/.test(ym)) throw new RangeError('MONTH_FORMAT');
    calendarDay(ym+'-01'); this.#checkRevision(expected);
    if (!this.#closed.has(ym)) { this.#closed.add(ym); this.#revision++; }
  }
  append(input:Entry,expected:bigint):'posted'|'duplicate' {
    const entry = checkedEntry(input), previous = this.#entries.get(entry.id);
    if (previous) {
      if (signature(previous) !== signature(entry)) throw new Error('TX_ID_CONFLICT');
      return 'duplicate';
    }
    this.#checkRevision(expected);
    if (this.#closed.has(entry.date.slice(0,7))) throw new Error('MONTH_CLOSED');
    const next = entry.postings.map(p=>[p.account,money(this.balance(p.account)+p.debit-p.credit)] as const);
    // सर्व तपासण्या यशस्वी झाल्यावरच state बदलतो.
    for (const [account,value] of next) this.#balances.set(account,value);
    this.#entries.set(entry.id,entry); this.#revision++;
    return 'posted';
  }
}

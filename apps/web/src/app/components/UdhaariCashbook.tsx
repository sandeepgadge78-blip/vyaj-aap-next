import {useState, type FormEvent} from 'react';
import type {FinancialEvent} from '@vyaj/finance/unified.js';
import type {LoanSummary, PortfolioView, UdhaariSummary} from '../engine.js';
import {formatInr, parseRupeesStrict, safeId, todayIst, validCalendarDate} from '../money.js';

interface UdhaariScreenProps {
  items: UdhaariSummary[];
  hideAmounts: boolean;
  onCommit: (events: readonly FinancialEvent[]) => Promise<void>;
  onSaveUdhaariMeta: (id: string, name: string, mobile: string) => void;
}

export function UdhaariScreen({items, hideAmounts, onCommit, onSaveUdhaariMeta}: UdhaariScreenProps) {
  const [tab, setTab] = useState<'pending' | 'paid'>('pending');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [amount, setAmount] = useState('');
  const [medium, setMedium] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [date, setDate] = useState(todayIst());
  const [actionAmt, setActionAmt] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const visible = items.filter(u => tab === 'pending' ? u.outstanding > 0n : u.outstanding === 0n);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      const clean = name.trim();
      if (!clean) throw new Error('व्यक्तीचे नाव आवश्यक आहे.');
      const amtP = parseRupeesStrict(amount);
      const validDate = validCalendarDate(date);
      const accId = safeId('ud');
      const txId = safeId('udop');
      await onCommit([{
        id: txId,
        date: validDate,
        kind: 'udhaari',
        command: {id: txId, account: accId, date: validDate, kind: 'open', amount: amtP, medium}
      }]);
      onSaveUdhaariMeta(accId, clean, mobile.trim());
      setName(''); setMobile(''); setAmount('');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'उधारी नोंद अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  async function handleRepayOrTopup(u: UdhaariSummary, kind: 'repay' | 'topup') {
    setErr(null); setBusy(true);
    try {
      const raw = actionAmt[u.id] ?? '';
      const amtP = parseRupeesStrict(raw);
      const d = validCalendarDate(todayIst());
      const txId = safeId('udtx');
      await onCommit([{
        id: txId,
        date: d,
        kind: 'udhaari',
        command: {id: txId, account: u.id, date: d, kind, amount: amtP, medium}
      }]);
      setActionAmt(prev => ({...prev, [u.id]: ''}));
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'उधारी व्यवहार अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="udhaari-screen">
      <form className="card stack" onSubmit={handleAdd}>
        <strong>नवीन उधारी नोंद</strong>
        {err && <div className="error-box">{err}</div>}
        <div className="form-grid">
          <div className="field"><label>व्यक्तीचे नाव *</label><input data-testid="ud-name" value={name} onChange={e => setName(e.target.value)} required /></div>
          <div className="field"><label>मोबाईल</label><input value={mobile} onChange={e => setMobile(e.target.value)} /></div>
          <div className="field"><label>रक्कम (₹) *</label><input data-testid="ud-amt" value={amount} onChange={e => setAmount(e.target.value)} required /></div>
          <div className="field">
            <label>माध्यम</label>
            <select value={medium} onChange={e => setMedium(e.target.value as 'cash' | 'upi' | 'bank')}>
              <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option>
            </select>
          </div>
          <div className="field"><label>दिनांक</label><input type="date" value={date} onChange={e => setDate(e.target.value)} required /></div>
        </div>
        <button type="submit" className="primary" data-testid="ud-submit" disabled={busy}>उधारी नोंदवा</button>
      </form>

      <div className="row">
        <button type="button" className={tab === 'pending' ? 'active' : ''} onClick={() => setTab('pending')}>बाकी उधारी</button>
        <button type="button" className={tab === 'paid' ? 'active' : ''} onClick={() => setTab('paid')}>जमा उधारी</button>
      </div>

      {visible.map(u => (
        <div key={u.id} className="card stack">
          <div className="row" style={{justifyContent: 'space-between'}}>
            <div>
              <strong>{u.name}</strong> <span className="pill">{u.status}</span>
              <div style={{fontSize: '0.84rem', color: 'var(--muted)'}}>
                दिलेली: {formatInr(u.given, hideAmounts)} · परत: {formatInr(u.repaid, hideAmounts)} · बाकी: {formatInr(u.outstanding, hideAmounts)}
              </div>
            </div>
          </div>
          {u.outstanding > 0n && (
            <div className="row">
              <input
                style={{maxWidth: 180}}
                placeholder="रक्कम (₹)"
                value={actionAmt[u.id] ?? ''}
                onChange={e => setActionAmt(prev => ({...prev, [u.id]: e.target.value}))}
              />
              <button type="button" className="primary" disabled={busy} onClick={() => handleRepayOrTopup(u, 'repay')}>परतफेड</button>
              <button type="button" disabled={busy} onClick={() => handleRepayOrTopup(u, 'topup')}>+ आणखी द्या</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

interface CashbookScreenProps {
  portfolio: PortfolioView;
  activeYm: string;
  hideAmounts: boolean;
  onCommit: (events: readonly FinancialEvent[]) => Promise<void>;
}

export function CashbookScreen({portfolio, activeYm, hideAmounts, onCommit}: CashbookScreenProps) {
  const [date, setDate] = useState(todayIst());
  const [type, setType] = useState<'in' | 'out'>('in');
  const [account, setAccount] = useState<'cash' | 'bank'>('cash');
  const [counterparty, setCounterparty] = useState<'capital' | 'expense'>('capital');
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleManual(e: FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      const validDate = validCalendarDate(date);
      const amtP = parseRupeesStrict(amount);
      if (amtP <= 0n) throw new Error('रक्कम ₹0 पेक्षा जास्त असावी.');
      const txId = safeId('cb');
      const postings = type === 'in'
        ? [{account, debit: amtP, credit: 0n}, {account: counterparty, debit: 0n, credit: amtP}]
        : [{account: counterparty, debit: amtP, credit: 0n}, {account, debit: 0n, credit: amtP}];
      await onCommit([{id: txId, date: validDate, kind: 'manual', entry: {id: txId, date: validDate, postings}}]);
      setAmount('');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'नोंद अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  async function handleCloseMonth() {
    setErr(null); setBusy(true);
    try {
      const d = todayIst();
      await onCommit([{id: safeId('lock'), date: d, kind: 'lock', through: activeYm}]);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'महिना बंद अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="cashbook-screen">
      <div className="grid">
        <div className="card"><small>Cash Balance</small><div className="metric-val">{formatInr(portfolio.cashBalance, hideAmounts)}</div></div>
        <div className="card"><small>Bank / UPI Balance</small><div className="metric-val">{formatInr(portfolio.bankBalance, hideAmounts)}</div></div>
        <div className="card"><small>Capital</small><div className="metric-val">{formatInr(portfolio.capitalBalance, hideAmounts)}</div></div>
        <div className="card"><small>Expense</small><div className="metric-val">{formatInr(portfolio.expenseBalance, hideAmounts)}</div></div>
      </div>

      <form className="card stack" onSubmit={handleManual}>
        <strong>कॅशबुक जमा / खर्च (Double-Entry)</strong>
        {err && <div className="error-box">{err}</div>}
        <div className="form-grid">
          <div className="field"><label>तारीख</label><input type="date" value={date} onChange={e => setDate(e.target.value)} required /></div>
          <div className="field">
            <label>प्रकार</label>
            <select value={type} onChange={e => setType(e.target.value as 'in' | 'out')}>
              <option value="in">जमा (+)</option><option value="out">खर्च / काढणे (-)</option>
            </select>
          </div>
          <div className="field">
            <label>खाते</label>
            <select value={account} onChange={e => setAccount(e.target.value as 'cash' | 'bank')}>
              <option value="cash">Cash</option><option value="bank">Bank / UPI</option>
            </select>
          </div>
          <div className="field">
            <label>हेतू</label>
            <select value={counterparty} onChange={e => setCounterparty(e.target.value as 'capital' | 'expense')}>
              <option value="capital">भांडवल (Capital)</option><option value="expense">खर्च (Expense)</option>
            </select>
          </div>
          <div className="field"><label>रक्कम (₹)</label><input value={amount} onChange={e => setAmount(e.target.value)} required /></div>
        </div>
        <div className="row">
          <button type="submit" className="primary" disabled={busy}>नोंद करा</button>
          <button type="button" className="danger" disabled={busy || (portfolio.lockedThrough !== null && activeYm <= portfolio.lockedThrough)} onClick={handleCloseMonth}>
            {portfolio.lockedThrough && activeYm <= portfolio.lockedThrough ? `${activeYm} बंद आहे ✓` : `${activeYm} महिना बंद (Lock) करा`}
          </button>
        </div>
      </form>

      <div className="card stack">
        <strong>Double-Entry Journal नोंदी ({portfolio.entries.length})</strong>
        <div style={{overflowX: 'auto'}}>
          <table>
            <thead><tr><th>तारीख</th><th>ID</th><th>खाती व रक्कम</th></tr></thead>
            <tbody>
              {[...portfolio.entries].reverse().slice(0, 25).map(e => (
                <tr key={e.id}>
                  <td>{e.date}</td>
                  <td><code>{e.id}</code></td>
                  <td>{e.postings.map(p => `${p.account}: ${p.debit > 0n ? '+' + formatInr(p.debit, hideAmounts) : '-' + formatInr(p.credit, hideAmounts)}`).join(' | ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface QuickCollectionProps {
  loans: LoanSummary[];
  hideAmounts: boolean;
  onOpenCustomer: (id: string) => void;
  onCommit: (events: readonly FinancialEvent[]) => Promise<void>;
}

export function QuickCollectionScreen({loans, hideAmounts, onOpenCustomer, onCommit}: QuickCollectionProps) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [medium, setMedium] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const active = loans.filter(l => !l.meta.closed);

  async function collect(l: LoanSummary) {
    setErr(null); setBusy(true);
    try {
      const amtP = parseRupeesStrict(amounts[l.id] ?? '');
      const d = todayIst();
      const duePay = amtP <= l.due ? amtP : l.due;
      const adv = amtP - duePay;
      const id = safeId('qc');
      await onCommit([{
        id, date: d, kind: 'collect', loan: l.id, effectiveMonth: null,
        command: {id, date: d, kind: 'payment', amount: amtP, medium, split: {dues: duePay > 0n ? [{month: d.slice(0, 7), amount: duePay}] : [], principal: 0n}, advance: adv}
      }]);
      setAmounts(prev => ({...prev, [l.id]: ''}));
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'वसुली अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="collection-screen">
      <div className="card row" style={{justifyContent: 'space-between'}}>
        <strong>फास्ट वसुली ({active.length} सक्रिय खाती)</strong>
        <select style={{maxWidth: 160}} value={medium} onChange={e => setMedium(e.target.value as 'cash' | 'upi' | 'bank')}>
          <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option>
        </select>
      </div>
      {err && <div className="error-box">{err}</div>}
      {active.map(l => (
        <div key={l.id} className="list-item" style={{flexWrap: 'wrap'}}>
          <div>
            <strong>{l.meta.name}</strong>
            <div style={{fontSize: '0.84rem', color: 'var(--muted)'}}>
              बाकी व्याज: {formatInr(l.due, hideAmounts)} · मासिक व्याज: {formatInr(l.monthInterest, hideAmounts)}
            </div>
          </div>
          <div className="row">
            <input
              style={{width: 130}}
              placeholder="रक्कम (₹)"
              value={amounts[l.id] ?? ''}
              onChange={e => setAmounts(prev => ({...prev, [l.id]: e.target.value}))}
            />
            <button type="button" className="primary" disabled={busy} onClick={() => collect(l)}>जमा</button>
            <button type="button" onClick={() => onOpenCustomer(l.id)}>तपशील</button>
          </div>
        </div>
      ))}
    </div>
  );
}

import {useState, type FormEvent} from 'react';
import type {FinancialEvent} from '@vyaj/finance/unified.js';
import {
  allocateDuesFifo,
  type AppPreferences,
  type CustomerProfileMeta,
  type LoanSummary,
  type PortfolioView,
  type UdhaariProfileMeta,
  type UdhaariSummary
} from '../engine.js';
import {formatInr, parseRateStrict, parseRupeesStrict, safeId, todayIst, validCalendarDate} from '../money.js';
import {buildReceiptQr, exportCashbookCsv, printHtmlA4} from '../reports.js';

interface UdhaariScreenProps {
  items: UdhaariSummary[];
  prefs: AppPreferences;
  hideAmounts: boolean;
  onCommit: (events: readonly FinancialEvent[]) => Promise<void>;
  onSaveUdhaariMeta: (id: string, patch: UdhaariProfileMeta) => void;
  onSaveConvertedLoanMeta: (meta: CustomerProfileMeta) => void;
  onOpenLoan: (loanId: string) => void;
}

export function UdhaariScreen({items, prefs, hideAmounts, onCommit, onSaveUdhaariMeta, onSaveConvertedLoanMeta, onOpenLoan}: UdhaariScreenProps) {
  const [tab, setTab] = useState<'pending' | 'due' | 'paid'>('pending');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [amount, setAmount] = useState('');
  const [promiseDate, setPromiseDate] = useState('');
  const [medium, setMedium] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [date, setDate] = useState(todayIst());
  const [dupTarget, setDupTarget] = useState<UdhaariSummary | null>(null);
  const [passbookItem, setPassbookItem] = useState<UdhaariSummary | null>(null);
  const [actionAmt, setActionAmt] = useState<Record<string, string>>({});
  const [convertTarget, setConvertTarget] = useState<UdhaariSummary | null>(null);
  const [convRate, setConvRate] = useState(prefs.defaultRate || '2');
  const [convPeriod, setConvPeriod] = useState<'monthly' | 'daily' | 'yearly'>('monthly');
  const [convMethod, setConvMethod] = useState<'reducing' | 'flat'>('reducing');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const todayIso = todayIst();
  const visible = items.filter(u => {
    if (tab === 'paid') return u.outstanding === 0n;
    if (tab === 'due') return u.outstanding > 0n && Boolean(u.promiseDate && u.promiseDate <= todayIso);
    return u.outstanding > 0n;
  });

  async function commitNewUdhaari(clean: string, amtP: bigint, validDate: string) {
    const accId = safeId('ud');
    const txId = safeId('udop');
    await onCommit([{
      id: txId,
      date: validDate,
      kind: 'udhaari',
      command: {id: txId, account: accId, date: validDate, kind: 'open', amount: amtP, medium}
    }]);
    onSaveUdhaariMeta(accId, {
      name: clean,
      mobile: mobile.trim(),
      ...(promiseDate.trim() ? {promiseDate: promiseDate.trim()} : {})
    });
    setName(''); setMobile(''); setAmount(''); setPromiseDate(''); setDupTarget(null);
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      const clean = name.trim();
      if (!clean) throw new Error('व्यक्तीचे नाव आवश्यक आहे.');
      const amtP = parseRupeesStrict(amount);
      const validDate = validCalendarDate(date);
      const dup = items.find(u => u.outstanding > 0n && u.name.trim().toLowerCase() === clean.toLowerCase());
      if (dup && !dupTarget) {
        setDupTarget(dup);
        setBusy(false);
        return;
      }
      await commitNewUdhaari(clean, amtP, validDate);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'उधारी नोंद अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  async function handleTopupExisting(existing: UdhaariSummary) {
    setErr(null); setBusy(true);
    try {
      const amtP = parseRupeesStrict(amount);
      const d = validCalendarDate(date);
      const txId = safeId('udtp');
      await onCommit([{
        id: txId,
        date: d,
        kind: 'udhaari',
        command: {id: txId, account: existing.id, date: d, kind: 'topup', amount: amtP, medium}
      }]);
      setName(''); setMobile(''); setAmount(''); setPromiseDate(''); setDupTarget(null);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Top-up अयशस्वी');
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

  async function handleConvert(e: FormEvent) {
    e.preventDefault();
    if (!convertTarget) return;
    setErr(null); setBusy(true);
    try {
      const rateScaled = parseRateStrict(convRate);
      const d = validCalendarDate(todayIst());
      const loanId = safeId('loan');
      await onCommit([{
        id: safeId('conv'),
        date: d,
        kind: 'convert-udhaari',
        udhaari: convertTarget.id,
        loan: loanId,
        terms: {
          rate: rateScaled,
          period: convPeriod,
          method: convMethod,
          flatBase: convMethod === 'flat' ? convertTarget.outstanding : null,
          fixedMonthly: null
        },
        compoundEnabled: false
      }]);
      onSaveConvertedLoanMeta({
        id: loanId,
        name: convertTarget.name,
        mobile: convertTarget.mobile,
        guarantor: '',
        jobType: 'other',
        department: '',
        note: `उधारीतून वर्ग (${convertTarget.date})`,
        closed: false,
        promises: []
      });
      setConvertTarget(null);
      onOpenLoan(loanId);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'उधारी रूपांतरण अयशस्वी');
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
          <div className="field"><label>वायदा दिनांक (ऐच्छिक)</label><input type="date" value={promiseDate} onChange={e => setPromiseDate(e.target.value)} /></div>
        </div>
        <button type="submit" className="primary" data-testid="ud-submit" disabled={busy}>उधारी नोंदवा</button>
      </form>

      {dupTarget && (
        <div className="card stack" style={{borderColor: 'var(--warn)'}} data-testid="ud-dup-prompt">
          <strong>"{dupTarget.name}" यांची {formatInr(dupTarget.outstanding, hideAmounts)} उधारी आधीच सुरू आहे!</strong>
          <div className="row">
            <button type="button" className="primary" onClick={() => handleTopupExisting(dupTarget)}>त्याच खात्यात Top-up करा</button>
            <button type="button" onClick={async () => {
              setBusy(true);
              try {
                await commitNewUdhaari(name.trim(), parseRupeesStrict(amount), validCalendarDate(date));
              } finally {
                setBusy(false);
              }
            }}>स्वतंत्र नवीन नोंद करा</button>
            <button type="button" onClick={() => setDupTarget(null)}>रद्द</button>
          </div>
        </div>
      )}

      <div className="tabs">
        <button type="button" className={tab === 'pending' ? 'active' : ''} onClick={() => setTab('pending')}>बाकी उधारी</button>
        <button type="button" className={tab === 'due' ? 'active' : ''} onClick={() => setTab('due')}>वायदा / देय आज</button>
        <button type="button" className={tab === 'paid' ? 'active' : ''} onClick={() => setTab('paid')}>जमा उधारी</button>
      </div>

      {visible.map(u => (
        <div key={u.id} className="card stack">
          <div className="row" style={{justifyContent: 'space-between'}}>
            <div>
              <strong>{u.name}</strong> <span className="pill">{u.status}</span>
              {u.promiseDate && <span className="pill">वायदा: {u.promiseDate}</span>}
              <div style={{fontSize: '0.84rem', color: 'var(--muted)'}}>
                दिलेली: {formatInr(u.given, hideAmounts)} · परत: {formatInr(u.repaid, hideAmounts)} · बाकी: {formatInr(u.outstanding, hideAmounts)}
              </div>
            </div>
            <div className="row">
              <button type="button" data-testid={`ud-passbook-${u.id}`} onClick={() => setPassbookItem(u)}>पासबुक + QR</button>
              <button type="button" className="danger" onClick={() => onSaveUdhaariMeta(u.id, {name: u.name, mobile: u.mobile, note: u.note, promiseDate: u.promiseDate, deleted: true, deletedAt: todayIst()})}>
                रीसायकल बिन
              </button>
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
              <button type="button" data-testid={`ud-convert-${u.id}`} disabled={busy} onClick={() => setConvertTarget(u)}>व्याज खात्यात वर्ग</button>
            </div>
          )}
        </div>
      ))}

      {passbookItem && (() => {
        const qr = buildReceiptQr(prefs, passbookItem.name, passbookItem.outstanding);
        return (
          <div className="modal-backdrop" onClick={() => setPassbookItem(null)}>
            <div className="modal-card stack" data-testid="ud-passbook-modal" onClick={e => e.stopPropagation()}>
              <div className="row" style={{justifyContent: 'space-between'}}>
                <strong>उधारी पासबुक — {passbookItem.name}</strong>
                <button type="button" onClick={() => setPassbookItem(null)}>बंद</button>
              </div>
              <div>मूळ: {formatInr(passbookItem.original, hideAmounts)} · एकूण दिले: {formatInr(passbookItem.given, hideAmounts)} · परत: {formatInr(passbookItem.repaid, hideAmounts)} · <strong>बाकी: {formatInr(passbookItem.outstanding, hideAmounts)}</strong></div>
              {qr.svgUrl ? (
                <div className="stack" style={{alignItems: 'center'}}>
                  <img src={qr.svgUrl} alt="Offline UPI QR" style={{width: 170, height: 170, background: '#fff', padding: 8, borderRadius: 10}} />
                </div>
              ) : (
                <small style={{color: 'var(--warn)'}}>QR साठी सेटिंग्जमध्ये UPI ID जोडा.</small>
              )}
              <div className="row">
                <button type="button" onClick={() => printHtmlA4(`<div class="a4-sheet"><h2>उधारी पावती — ${passbookItem.name}</h2><p>दिनांक: ${passbookItem.date}</p><p>दिलेली: ${formatInr(passbookItem.given)} | परत: ${formatInr(passbookItem.repaid)} | बाकी: ${formatInr(passbookItem.outstanding)}</p></div>`)}>
                  A4 प्रिंट
                </button>
                <a
                  href={`https://wa.me/${passbookItem.mobile ? '91' + passbookItem.mobile.replace(/\D/g, '').slice(-10) : ''}?text=${encodeURIComponent(`नमस्कार ${passbookItem.name}, उधारी बाकी ${formatInr(passbookItem.outstanding, false)} आहे. — ${prefs.bizName}`)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <button type="button" className="primary">WhatsApp पाठवा</button>
                </a>
              </div>
            </div>
          </div>
        );
      })()}

      {convertTarget && (
        <div className="modal-backdrop" onClick={() => setConvertTarget(null)}>
          <form className="modal-card stack" data-testid="udhaari-convert-modal" onSubmit={handleConvert} onClick={e => e.stopPropagation()}>
            <div className="row" style={{justifyContent: 'space-between'}}>
              <strong>उधारी → व्याज खाते रूपांतरण ({convertTarget.name})</strong>
              <button type="button" onClick={() => setConvertTarget(null)}>बंद</button>
            </div>
            <div>वर्ग होणारे मुद्दल (Non-cash): <strong>{formatInr(convertTarget.outstanding, hideAmounts)}</strong></div>
            <div className="form-grid">
              <div className="field"><label>व्याजदर (%)</label><input data-testid="conv-rate" value={convRate} onChange={e => setConvRate(e.target.value)} required /></div>
              <div className="field">
                <label>कालावधी</label>
                <select value={convPeriod} onChange={e => setConvPeriod(e.target.value as 'monthly' | 'daily' | 'yearly')}>
                  <option value="monthly">मासिक</option><option value="daily">दैनिक</option><option value="yearly">वार्षिक</option>
                </select>
              </div>
              <div className="field">
                <label>पद्धत</label>
                <select value={convMethod} onChange={e => setConvMethod(e.target.value as 'reducing' | 'flat')}>
                  <option value="reducing">Reducing</option><option value="flat">Flat</option>
                </select>
              </div>
            </div>
            <button type="submit" className="primary" data-testid="conv-submit" disabled={busy}>व्याज खात्यात वर्ग करा</button>
          </form>
        </div>
      )}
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

  async function handleReverseManual(targetId: string) {
    setErr(null); setBusy(true);
    try {
      await onCommit([{id: safeId('rev'), date: todayIst(), kind: 'reverse-manual', target: targetId}]);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'रद्द करणे अयशस्वी');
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
        <div className="row" style={{justifyContent: 'space-between'}}>
          <strong>Double-Entry Journal नोंदी ({portfolio.entries.length})</strong>
          <button type="button" data-testid="cashbook-export-csv" onClick={() => exportCashbookCsv(portfolio, activeYm)}>कॅशबुक CSV</button>
        </div>
        <div style={{overflowX: 'auto'}}>
          <table>
            <thead><tr><th>तारीख</th><th>ID</th><th>खाती व रक्कम</th><th>कृती</th></tr></thead>
            <tbody>
              {[...portfolio.entries].reverse().slice(0, 25).map(e => (
                <tr key={e.id}>
                  <td>{e.date}</td>
                  <td><code>{e.id}</code></td>
                  <td>{e.postings.map(p => `${p.account}: ${p.debit > 0n ? '+' + formatInr(p.debit, hideAmounts) : '-' + formatInr(p.credit, hideAmounts)}`).join(' | ')}</td>
                  <td>
                    {portfolio.reversibleManualIds.includes(e.id) && (
                      <button type="button" className="danger" disabled={busy} onClick={() => handleReverseManual(e.id)}>रद्द (Reverse)</button>
                    )}
                  </td>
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
      const alloc = allocateDuesFifo(l.duesByMonth, d.slice(0, 7), amtP);
      const id = safeId('qc');
      await onCommit([{
        id, date: d, kind: 'collect', loan: l.id, effectiveMonth: null,
        command: {id, date: d, kind: 'payment', amount: amtP, medium, split: {dues: alloc.dues, principal: 0n}, advance: alloc.remaining}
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

import {useMemo, useState, type FormEvent} from 'react';
import type {CustomerTab} from '../../navigation/core.js';
import type {FinancialEvent} from '@vyaj/finance/unified.js';
import {settlementQuote} from '@vyaj/finance/settlement.js';
import type {CustomerProfileMeta, LoanSummary} from '../engine.js';
import {formatInr, matchesMarathiSearch, parseRateStrict, parseRupeesStrict, safeId, todayIst, validCalendarDate} from '../money.js';

interface CustomersListProps {
  loans: LoanSummary[];
  activeYm: string;
  hideAmounts: boolean;
  showNewForm: boolean;
  onOpenNew: () => void;
  onOpenCustomer: (id: string) => void;
  onCreateLoan: (event: FinancialEvent, meta: CustomerProfileMeta) => Promise<void>;
}

export function CustomersListScreen({
  loans,
  activeYm,
  hideAmounts,
  showNewForm,
  onOpenNew,
  onOpenCustomer,
  onCreateLoan
}: CustomersListProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'paid' | 'closed'>('all');
  const [jobFilter, setJobFilter] = useState<'all' | 'govt' | 'private'>('all');

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [guarantor, setGuarantor] = useState('');
  const [jobType, setJobType] = useState<'govt' | 'private' | 'business' | 'other'>('other');
  const [principal, setPrincipal] = useState('');
  const [rate, setRate] = useState('2');
  const [period, setPeriod] = useState<'monthly' | 'daily' | 'yearly'>('monthly');
  const [method, setMethod] = useState<'reducing' | 'flat'>('reducing');
  const [medium, setMedium] = useState<'cash' | 'bank' | 'upi'>('cash');
  const [date, setDate] = useState(todayIst());
  const [compoundEnabled, setCompoundEnabled] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    return loans.filter(l => {
      if (!matchesMarathiSearch(search, [l.meta.name, l.meta.mobile, l.meta.guarantor, l.id])) return false;
      if (statusFilter === 'closed' && !l.meta.closed) return false;
      if (statusFilter !== 'closed' && l.meta.closed) return false;
      if (statusFilter === 'due' && l.due === 0n) return false;
      if (statusFilter === 'paid' && l.due > 0n) return false;
      if (jobFilter !== 'all' && l.meta.jobType !== jobFilter) return false;
      return true;
    });
  }, [loans, search, statusFilter, jobFilter]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const cleanName = name.trim();
      if (!cleanName) throw new Error('ग्राहकाचे नाव आवश्यक आहे.');
      const prinP = parseRupeesStrict(principal);
      if (prinP <= 0n) throw new Error('मुद्दल ₹0 पेक्षा जास्त असावे.');
      const rateScaled = parseRateStrict(rate);
      const validDate = validCalendarDate(date);
      const loanId = safeId('loan');
      const txId = safeId('open');
      const ev: FinancialEvent = {
        id: txId,
        date: validDate,
        kind: 'open-loan',
        loan: loanId,
        principal: prinP,
        terms: {
          rate: rateScaled,
          period,
          method,
          flatBase: method === 'flat' ? prinP : null,
          fixedMonthly: null
        },
        medium,
        compoundEnabled
      };
      const meta: CustomerProfileMeta = {
        id: loanId,
        name: cleanName,
        mobile: mobile.trim(),
        guarantor: guarantor.trim(),
        jobType,
        department: '',
        note: '',
        closed: false,
        promises: []
      };
      setBusy(true);
      await onCreateLoan(ev, meta);
      setName(''); setMobile(''); setGuarantor(''); setPrincipal('');
      onOpenCustomer(loanId);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'कर्ज नोंद अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="customers-screen">
      <div className="card stack">
        <div className="row" style={{justifyContent: 'space-between'}}>
          <strong>ग्राहक यादी ({filtered.length}) — {activeYm}</strong>
          <button type="button" className="primary" data-testid="btn-new-loan" onClick={onOpenNew}>
            + नवीन ग्राहक / कर्ज
          </button>
        </div>

        <input
          data-testid="customer-search"
          placeholder="नाव, मोबाईल किंवा जामीनदार शोधा..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        <div className="row">
          {(['all', 'due', 'paid', 'closed'] as const).map(st => (
            <button
              key={st}
              type="button"
              className={statusFilter === st ? 'active' : ''}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'all' ? 'सक्रिय' : st === 'due' ? 'बाकी' : st === 'paid' ? 'पूर्ण जमा' : 'बंद खाती'}
            </button>
          ))}
          {(['all', 'govt', 'private'] as const).map(jb => (
            <button
              key={jb}
              type="button"
              className={jobFilter === jb ? 'active' : ''}
              onClick={() => setJobFilter(jb)}
            >
              {jb === 'all' ? 'सर्व नोकरी' : jb === 'govt' ? 'Govt' : 'Pvt'}
            </button>
          ))}
        </div>
      </div>

      {showNewForm && (
        <form className="card stack" onSubmit={handleCreate} data-testid="new-loan-form">
          <strong>नवीन ग्राहक आणि कर्ज खाते</strong>
          {err && <div className="error-box">{err}</div>}
          <div className="form-grid">
            <div className="field">
              <label htmlFor="nl-name">ग्राहकाचे नाव *</label>
              <input id="nl-name" data-testid="nl-name" value={name} onChange={e => setName(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="nl-mob">मोबाईल</label>
              <input id="nl-mob" value={mobile} onChange={e => setMobile(e.target.value)} maxLength={15} />
            </div>
            <div className="field">
              <label htmlFor="nl-guar">जामीनदार</label>
              <input id="nl-guar" value={guarantor} onChange={e => setGuarantor(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="nl-job">नोकरी / व्यवसाय</label>
              <select id="nl-job" value={jobType} onChange={e => setJobType(e.target.value as 'govt' | 'private' | 'business' | 'other')}>
                <option value="other">इतर</option>
                <option value="govt">सरकारी (Govt)</option>
                <option value="private">खाजगी (Pvt)</option>
                <option value="business">व्यवसाय</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="nl-prin">मुद्दल (₹) *</label>
              <input id="nl-prin" data-testid="nl-prin" value={principal} onChange={e => setPrincipal(e.target.value)} placeholder="50000" required />
            </div>
            <div className="field">
              <label htmlFor="nl-rate">व्याजदर (%) *</label>
              <input id="nl-rate" data-testid="nl-rate" value={rate} onChange={e => setRate(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="nl-per">व्याज कालावधी</label>
              <select id="nl-per" value={period} onChange={e => setPeriod(e.target.value as 'monthly' | 'daily' | 'yearly')}>
                <option value="monthly">मासिक</option>
                <option value="daily">दैनिक</option>
                <option value="yearly">वार्षिक (Actual/365)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="nl-method">पद्धत</label>
              <select id="nl-method" value={method} onChange={e => setMethod(e.target.value as 'reducing' | 'flat')}>
                <option value="reducing">Reducing</option>
                <option value="flat">Flat</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="nl-med">माध्यम</label>
              <select id="nl-med" value={medium} onChange={e => setMedium(e.target.value as 'cash' | 'bank' | 'upi')}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank">Bank</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="nl-date">दिनांक</label>
              <input id="nl-date" type="date" value={date} onChange={e => setDate(e.target.value)} required />
            </div>
          </div>
          <label className="row" style={{cursor: 'pointer'}}>
            <input type="checkbox" style={{width: 'auto'}} checked={compoundEnabled} onChange={e => setCompoundEnabled(e.target.checked)} />
            <span>चक्रवाढ (Compound) पर्याय सक्षम ठेवा</span>
          </label>
          <button type="submit" className="primary" data-testid="nl-submit" disabled={busy}>
            {busy ? 'जतन होत आहे...' : 'खाते उघडा (BigInt Commit)'}
          </button>
        </form>
      )}

      <div className="stack">
        {filtered.length === 0 ? (
          <div className="card">कोणतेही ग्राहक खाते आढळले नाही.</div>
        ) : (
          filtered.map(l => (
            <div key={l.id} className="list-item" data-testid={`customer-row-${l.id}`}>
              <div>
                <strong>{l.meta.name}</strong> {l.meta.closed && <span className="pill">बंद</span>}
                <div style={{fontSize: '0.84rem', color: 'var(--muted)'}}>
                  मुद्दल: {formatInr(l.actualPrincipal, hideAmounts)} · मासिक व्याज: {formatInr(l.monthInterest, hideAmounts)} · बाकी व्याज: {formatInr(l.due, hideAmounts)}
                </div>
              </div>
              <button type="button" data-testid={`open-customer-${l.id}`} onClick={() => onOpenCustomer(l.id)}>
                उघडा
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

interface CustomerDetailProps {
  loan: LoanSummary;
  activeYm: string;
  tab: CustomerTab;
  hideAmounts: boolean;
  onTabChange: (tab: CustomerTab) => void;
  onCommit: (events: readonly FinancialEvent[]) => Promise<void>;
  onSaveMeta: (meta: CustomerProfileMeta) => void;
  onBack: () => void;
}

export function CustomerDetailScreen({
  loan,
  activeYm,
  tab,
  hideAmounts,
  onTabChange,
  onCommit,
  onSaveMeta,
  onBack
}: CustomerDetailProps) {
  const [payDate, setPayDate] = useState(todayIst());
  const [payAmount, setPayAmount] = useState('');
  const [payMedium, setPayMedium] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [payToPrincipal, setPayToPrincipal] = useState('');
  const [sendToWallet, setSendToWallet] = useState(false);

  const [newRate, setNewRate] = useState((Number(loan.terms.rate) / 10000).toString());
  const [effectiveYm, setEffectiveYm] = useState(activeYm);
  const [prinDelta, setPrinDelta] = useState('');
  const [prinAction, setPrinAction] = useState<'add' | 'reduce'>('add');

  const [mobInput, setMobInput] = useState(loan.meta.mobile);
  const [guarInput, setGuarInput] = useState(loan.meta.guarantor);
  const [noteInput, setNoteInput] = useState(loan.meta.note);
  const [promDate, setPromDate] = useState(todayIst());
  const [promAmt, setPromAmt] = useState('');
  const [promNote, setPromNote] = useState('');

  const [settleDate, setSettleDate] = useState(todayIst());
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const quote = useMemo(() => {
    try {
      const m = {
        month: activeYm,
        original: loan.actualPrincipal,
        principal: loan.monthPrincipal,
        base: loan.monthBase,
        terms: loan.terms,
        interest: loan.monthInterest,
        days: new Date(Date.UTC(Number(activeYm.slice(0, 4)), Number(activeYm.slice(5, 7)), 0)).getUTCDate(),
        locked: loan.monthLocked
      };
      if (settleDate.slice(0, 7) !== activeYm) return null;
      return settlementQuote({
        month: m,
        startDate: loan.startDate,
        asOf: settleDate,
        paidCurrent: 0n,
        pastDue: loan.due,
        lateFee: 0n,
        wallet: loan.wallet,
        proration: 'assessed-month'
      });
    } catch {
      return null;
    }
  }, [loan, activeYm, settleDate]);

  async function runAction(fn: () => Promise<void>) {
    setErr(null); setMsg(null); setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'कृती अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  async function handleAssess() {
    await runAction(async () => {
      const d = validCalendarDate(payDate);
      await onCommit([{id: safeId('assess'), date: d, kind: 'assess', loan: loan.id}]);
      setMsg(`${d.slice(0, 7)} महिन्याचे व्याज आकारले.`);
    });
  }

  async function handlePayment(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      const d = validCalendarDate(payDate);
      const amtP = parseRupeesStrict(payAmount);
      if (amtP <= 0n) throw new Error('रक्कम ₹0 पेक्षा जास्त असावी.');
      const prinP = payToPrincipal.trim() ? parseRupeesStrict(payToPrincipal) : 0n;
      let duePayP = 0n;
      let advanceP = 0n;
      const availForDueOrAdv = amtP - prinP;
      if (availForDueOrAdv < 0n) throw new Error('मुद्दल कपात एकूण रकमेपेक्षा जास्त असू शकत नाही.');
      if (sendToWallet) {
        advanceP = availForDueOrAdv;
      } else {
        duePayP = availForDueOrAdv <= loan.due ? availForDueOrAdv : loan.due;
        advanceP = availForDueOrAdv - duePayP;
      }
      const ev: FinancialEvent = {
        id: safeId('pay'),
        date: d,
        kind: 'collect',
        loan: loan.id,
        effectiveMonth: prinP > 0n ? d.slice(0, 7) : null,
        command: {
          id: '', // replaced below to match event id
          date: d,
          kind: 'payment',
          amount: amtP,
          medium: payMedium,
          split: {
            dues: duePayP > 0n ? [{month: d.slice(0, 7), amount: duePayP}] : [],
            principal: prinP
          },
          advance: advanceP
        }
      };
      const fixedEv: FinancialEvent = {...ev, command: {...ev.command, id: ev.id}};
      await onCommit([fixedEv]);
      setPayAmount(''); setPayToPrincipal('');
      setMsg('वसुली नोंद अचूक BigInt स्वरूपात जतन झाली.');
    });
  }

  async function handlePrincipalChange(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      const d = validCalendarDate(payDate);
      const deltaP = parseRupeesStrict(prinDelta);
      if (deltaP <= 0n) throw new Error('रक्कम ₹0 पेक्षा जास्त असावी.');
      const id = safeId('prin');
      const cmd = prinAction === 'add'
        ? {id, date: d, kind: 'disburse' as const, amount: deltaP, medium: payMedium}
        : {id, date: d, kind: 'payment' as const, amount: deltaP, medium: payMedium, split: {dues: [], principal: deltaP}, advance: 0n};
      await onCommit([{id, date: d, kind: 'collect', loan: loan.id, effectiveMonth: effectiveYm, command: cmd}]);
      setPrinDelta('');
      setMsg(prinAction === 'add' ? 'अतिरिक्त मुद्दल जोडले.' : 'मुद्दल कपात केली.');
    });
  }

  async function handleTermsUpdate(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      const d = validCalendarDate(payDate);
      const rateScaled = parseRateStrict(newRate);
      await onCommit([{
        id: safeId('terms'),
        date: d,
        kind: 'terms',
        loan: loan.id,
        effectiveMonth: effectiveYm,
        terms: {
          ...loan.terms,
          rate: rateScaled
        }
      }]);
      setMsg(`${effectiveYm} पासून नवीन व्याजदर लागू झाला (मागील हिशोब सुरक्षित).`);
    });
  }

  function handleSaveContacts() {
    onSaveMeta({...loan.meta, mobile: mobInput.trim(), guarantor: guarInput.trim(), note: noteInput});
    setMsg('ग्राहक माहिती जतन झाली.');
  }

  function handleAddPromise(e: FormEvent) {
    e.preventDefault();
    try {
      const d = validCalendarDate(promDate);
      const pAmt = promAmt.trim() ? parseRupeesStrict(promAmt).toString() : '0';
      const next = [...loan.meta.promises, {id: safeId('prom'), date: d, amountPaise: pAmt, note: promNote.trim(), status: 'pending' as const}];
      onSaveMeta({...loan.meta, promises: next});
      setPromAmt(''); setPromNote('');
      setMsg('वायदा जोडला.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'वायदा अवैध');
    }
  }

  return (
    <div className="stack" data-testid="customer-detail">
      <div className="card stack">
        <div className="row" style={{justifyContent: 'space-between'}}>
          <div>
            <strong>{loan.meta.name}</strong> <span className="pill">{loan.startDate}</span>
            {loan.meta.closed && <span className="pill danger">बंद खाते</span>}
          </div>
          <button type="button" onClick={onBack}>← यादीकडे</button>
        </div>

        <div className="grid">
          <div><small style={{color: 'var(--muted)'}}>सध्याचे मुद्दल</small><div className="metric-val">{formatInr(loan.actualPrincipal, hideAmounts)}</div></div>
          <div><small style={{color: 'var(--muted)'}}>{activeYm} व्याज</small><div className="metric-val">{formatInr(loan.monthInterest, hideAmounts)}</div></div>
          <div><small style={{color: 'var(--muted)'}}>एकूण बाकी व्याज</small><div className="metric-val">{formatInr(loan.due, hideAmounts)}</div></div>
          <div><small style={{color: 'var(--muted)'}}>अ‍ॅडव्हान्स वॉलेट</small><div className="metric-val">{formatInr(loan.wallet, hideAmounts)}</div></div>
        </div>

        <div className="row">
          {([
            ['accounts', 'हिशोब'],
            ['principal', 'मुद्दल/दर'],
            ['promises', 'वायदे/संपर्क'],
            ['tools', 'साधने']
          ] as const).map(([tId, label]) => (
            <button
              key={tId}
              type="button"
              data-testid={`ctab-${tId}`}
              aria-pressed={tab === tId}
              className={tab === tId ? 'active' : ''}
              onClick={() => onTabChange(tId)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {err && <div className="error-box">{err}</div>}
      {msg && <div className="info-box">{msg}</div>}

      {tab === 'accounts' && (
        <div className="card stack">
          <div className="row" style={{justifyContent: 'space-between'}}>
            <strong>व्याज आकारणी व वसुली</strong>
            <button type="button" data-testid="btn-assess-month" disabled={busy || loan.assessed} onClick={handleAssess}>
              {loan.assessed ? `${activeYm} व्याज आकारले` : `${activeYm} व्याज आकारा (Assess)`}
            </button>
          </div>
          <form onSubmit={handlePayment} className="stack">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="p-date">तारीख</label>
                <input id="p-date" type="date" value={payDate} onChange={e => setPayDate(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="p-amt">एकूण जमा रक्कम (₹)</label>
                <input id="p-amt" data-testid="pay-amount" value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="1000" required />
              </div>
              <div className="field">
                <label htmlFor="p-prin">त्यापैकी मुद्दल कपात (ऐच्छिक)</label>
                <input id="p-prin" value={payToPrincipal} onChange={e => setPayToPrincipal(e.target.value)} placeholder="0" />
              </div>
              <div className="field">
                <label htmlFor="p-med">माध्यम</label>
                <select id="p-med" value={payMedium} onChange={e => setPayMedium(e.target.value as 'cash' | 'upi' | 'bank')}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank">Bank</option>
                </select>
              </div>
            </div>
            <label className="row" style={{cursor: 'pointer'}}>
              <input type="checkbox" style={{width: 'auto'}} checked={sendToWallet} onChange={e => setSendToWallet(e.target.checked)} />
              <span>अतिरिक्त रक्कम थेट Advance Wallet मध्ये ठेवा</span>
            </label>
            <button type="submit" className="primary" data-testid="pay-submit" disabled={busy}>
              पैसे जमा नोंदवा
            </button>
          </form>
        </div>
      )}

      {tab === 'principal' && (
        <div className="stack">
          <form className="card stack" onSubmit={handlePrincipalChange}>
            <strong>मुद्दल वाढ किंवा कपात</strong>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="pr-act">प्रकार</label>
                <select id="pr-act" value={prinAction} onChange={e => setPrinAction(e.target.value as 'add' | 'reduce')}>
                  <option value="add">अतिरिक्त मुद्दल द्या (+)</option>
                  <option value="reduce">मुद्दल कपात जमा (-)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pr-amt">रक्कम (₹)</label>
                <input id="pr-amt" value={prinDelta} onChange={e => setPrinDelta(e.target.value)} placeholder="5000" required />
              </div>
              <div className="field">
                <label htmlFor="pr-eff">लागू महिना (YYYY-MM)</label>
                <input id="pr-eff" type="month" value={effectiveYm} onChange={e => setEffectiveYm(e.target.value)} required />
              </div>
            </div>
            <button type="submit" className="primary" disabled={busy}>मुद्दल बदल लागू करा</button>
          </form>

          <form className="card stack" onSubmit={handleTermsUpdate}>
            <strong>व्याजदर बदल (मागील महिने सुरक्षित राहतात)</strong>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="tm-rate">नवीन दर (%)</label>
                <input id="tm-rate" value={newRate} onChange={e => setNewRate(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="tm-eff">लागू महिना</label>
                <input id="tm-eff" type="month" value={effectiveYm} onChange={e => setEffectiveYm(e.target.value)} required />
              </div>
            </div>
            <button type="submit" disabled={busy}>दर बदला</button>
          </form>
        </div>
      )}

      {tab === 'promises' && (
        <div className="stack">
          <div className="card stack">
            <strong>संपर्क आणि शेरा</strong>
            <div className="form-grid">
              <div className="field"><label>मोबाईल</label><input value={mobInput} onChange={e => setMobInput(e.target.value)} /></div>
              <div className="field"><label>जामीनदार</label><input value={guarInput} onChange={e => setGuarInput(e.target.value)} /></div>
            </div>
            <div className="field"><label>शेरा</label><textarea rows={2} value={noteInput} onChange={e => setNoteInput(e.target.value)} /></div>
            <button type="button" className="primary" onClick={handleSaveContacts}>माहिती जतन करा</button>
          </div>

          <form className="card stack" onSubmit={handleAddPromise}>
            <strong>नवीन वायदा जोडा</strong>
            <div className="form-grid">
              <div className="field"><label>तारीख</label><input type="date" value={promDate} onChange={e => setPromDate(e.target.value)} required /></div>
              <div className="field"><label>अपेक्षित रक्कम (₹)</label><input value={promAmt} onChange={e => setPromAmt(e.target.value)} /></div>
              <div className="field"><label>नोंद</label><input value={promNote} onChange={e => setPromNote(e.target.value)} /></div>
            </div>
            <button type="submit">वायदा जतन करा</button>
          </form>

          {loan.meta.promises.map(p => (
            <div key={p.id} className="list-item">
              <div>
                <strong>{p.date}</strong> · {formatInr(BigInt(p.amountPaise), hideAmounts)}
                <div style={{fontSize: '0.84rem', color: 'var(--muted)'}}>{p.note || 'वायदा'}</div>
              </div>
              <button
                type="button"
                onClick={() => onSaveMeta({
                  ...loan.meta,
                  promises: loan.meta.promises.map(x => x.id === p.id ? {...x, status: x.status === 'done' ? 'pending' : 'done'} : x)
                })}
              >
                {p.status === 'done' ? 'पूर्ण ✓' : 'पूर्ण करा'}
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'tools' && (
        <div className="card stack">
          <strong>खाते बंद (Foreclosure Quote)</strong>
          <div className="field" style={{maxWidth: 220}}>
            <label>सेटलमेंट दिनांक ({activeYm} मधील)</label>
            <input type="date" value={settleDate} onChange={e => setSettleDate(e.target.value)} />
          </div>
          {quote ? (
            <div className="grid">
              <div className="card">
                <small>दिवसांनुसार (Pro-Rata · {quote.daysElapsed}/{quote.daysInMonth} दिवस)</small>
                <div className="metric-val">{formatInr(quote.proRata.payable, hideAmounts)}</div>
                <small style={{color: 'var(--muted)'}}>व्याज: {formatInr(quote.proRata.interest, hideAmounts)} · Wallet वजा: {formatInr(quote.proRata.walletApplied, hideAmounts)}</small>
              </div>
              <div className="card">
                <small>पूर्ण महिना सेटलमेंट</small>
                <div className="metric-val">{formatInr(quote.full.payable, hideAmounts)}</div>
                <small style={{color: 'var(--muted)'}}>व्याज: {formatInr(quote.full.interest, hideAmounts)} · Wallet वजा: {formatInr(quote.full.walletApplied, hideAmounts)}</small>
              </div>
            </div>
          ) : (
            <p style={{color: 'var(--muted)'}}>कोटेशन पाहण्यासाठी {activeYm} महिन्यातील तारीख निवडा.</p>
          )}
          <div className="row">
            <button
              type="button"
              onClick={() => onSaveMeta({...loan.meta, closed: !loan.meta.closed})}
            >
              {loan.meta.closed ? 'खाते पुन्हा सुरू करा' : 'खाते बंद चिन्हांकित करा'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import {useMemo, useState, type ChangeEvent, type FormEvent} from 'react';
import type {CustomerTab} from '../../navigation/core.js';
import type {FinancialEvent} from '@vyaj/finance/unified.js';
import {settlementQuote} from '@vyaj/finance/settlement.js';
import {allocateDuesFifo, type AppPreferences, type CustomerDocument, type CustomerProfileMeta, type LoanSummary} from '../engine.js';
import {formatInr, matchesMarathiSearch, parseRateStrict, parseRupeesStrict, safeId, shiftIsoDate, todayIst, validCalendarDate} from '../money.js';
import {buildPassbookA4Html, buildReceiptQr, buildVachanChitthiA4Html, downloadDigitalReceiptPng, printHtmlA4} from '../reports.js';
import {computeCustomerRisk} from '../riskMath';

interface CustomersListProps {
  loans: LoanSummary[];
  activeYm: string;
  hideAmounts: boolean;
  defaultRate?: string;
  showNewForm: boolean;
  onOpenNew: () => void;
  onOpenCustomer: (id: string) => void;
  onCreateLoan: (event: FinancialEvent, meta: CustomerProfileMeta) => Promise<void>;
}

export function CustomersListScreen({
  loans,
  activeYm,
  hideAmounts,
  defaultRate = '2',
  showNewForm,
  onOpenNew,
  onOpenCustomer,
  onCreateLoan
}: CustomersListProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'paid' | 'closed'>('all');
  const [jobFilter, setJobFilter] = useState<'all' | 'govt' | 'private'>('all');
  const [pageIdx, setPageIdx] = useState(0);
  const [showAllRows, setShowAllRows] = useState(false);

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [guarantor, setGuarantor] = useState('');
  const [jobType, setJobType] = useState<'govt' | 'private' | 'business' | 'other'>('other');
  const [principal, setPrincipal] = useState('');
  const [useFixedMonthly, setUseFixedMonthly] = useState(false);
  const [fixedMonthlyStr, setFixedMonthlyStr] = useState('');
  const [rate, setRate] = useState(defaultRate);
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
      const fixedP = useFixedMonthly ? parseRupeesStrict(fixedMonthlyStr) : null;
      if (fixedP !== null && fixedP <= 0n) throw new Error('ठराविक मासिक व्याज ₹0 पेक्षा जास्त असावे.');
      const rateScaled = useFixedMonthly ? 0n : parseRateStrict(rate);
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
          period: useFixedMonthly ? 'monthly' : period,
          method: useFixedMonthly ? 'reducing' : method,
          flatBase: !useFixedMonthly && method === 'flat' ? prinP : null,
          fixedMonthly: fixedP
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
            {!useFixedMonthly ? (
              <div className="field">
                <label htmlFor="nl-rate">व्याजदर (%) *</label>
                <input id="nl-rate" data-testid="nl-rate" value={rate} onChange={e => setRate(e.target.value)} required />
              </div>
            ) : (
              <div className="field">
                <label htmlFor="nl-fixed">ठराविक मासिक व्याज (₹) *</label>
                <input id="nl-fixed" data-testid="nl-fixed" value={fixedMonthlyStr} onChange={e => setFixedMonthlyStr(e.target.value)} placeholder="1500" required />
              </div>
            )}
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
          <div className="row">
            <label className="row" style={{cursor: 'pointer'}}>
              <input type="checkbox" style={{width: 'auto'}} checked={useFixedMonthly} onChange={e => setUseFixedMonthly(e.target.checked)} />
              <span>ठराविक मासिक व्याज (Fixed ₹)</span>
            </label>
            <label className="row" style={{cursor: 'pointer'}}>
              <input type="checkbox" style={{width: 'auto'}} checked={compoundEnabled} onChange={e => setCompoundEnabled(e.target.checked)} />
              <span>चक्रवाढ (Compound) पर्याय सक्षम ठेवा</span>
            </label>
          </div>
          {mobile.trim().length >= 8 && (() => {
            const dup = loans.find(l => l.meta.mobile.trim() === mobile.trim());
            return dup ? (
              <div className="info-box" data-testid="dup-mobile-notice">
                सूचना: हा मोबाईल क्रमांक "{dup.meta.name}" कडे आधीच आहे (स्वतंत्र खाते तयार होईल — Auto-merge नाही).
              </div>
            ) : null;
          })()}
          <button type="submit" className="primary" data-testid="nl-submit" disabled={busy}>
            {busy ? 'जतन होत आहे...' : 'खाते उघडा (BigInt Commit)'}
          </button>
        </form>
      )}

      <div className="stack">
        {filtered.length === 0 ? (
          <div className="card">कोणतेही ग्राहक खाते आढळले नाही.</div>
        ) : (() => {
          const PAGE_SIZE = 25;
          const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
          const safePage = Math.min(pageIdx, totalPages - 1);
          const displayed = showAllRows ? filtered : filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
          return (
            <>
              {filtered.length > PAGE_SIZE && (
                <div className="row" style={{justifyContent: 'space-between'}}>
                  <small style={{color: 'var(--muted)'}}>एकूण {filtered.length} खाती · पृष्ठ {safePage + 1}/{totalPages}</small>
                  <div className="row">
                    <button type="button" disabled={safePage === 0 || showAllRows} onClick={() => setPageIdx(p => Math.max(0, p - 1))}>◀ मागचे</button>
                    <button type="button" disabled={safePage >= totalPages - 1 || showAllRows} onClick={() => setPageIdx(p => Math.min(totalPages - 1, p + 1))}>पुढचे ▶</button>
                    <button type="button" onClick={() => setShowAllRows(v => !v)}>{showAllRows ? '२५ प्रति पृष्ठ' : 'सर्व दाखवा'}</button>
                  </div>
                </div>
              )}
              {displayed.map(l => (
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
              ))}
            </>
          );
        })()}
      </div>
    </div>
  );
}

interface CustomerDetailProps {
  loan: LoanSummary;
  prefs: AppPreferences;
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
  prefs,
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
  const [settleMode, setSettleMode] = useState<'proRata' | 'full'>('proRata');
  const [passbookTab, setPassbookTab] = useState<'all' | 'principal' | 'interest'>('all');
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [editProfile, setEditProfile] = useState(false);
  const [nameInput, setNameInput] = useState(loan.meta.name);
  const [deptInput, setDeptInput] = useState(loan.meta.department);
  const [docTitle, setDocTitle] = useState('');
  const [previewDoc, setPreviewDoc] = useState<CustomerDocument | null>(null);
  const [walletActionAmt, setWalletActionAmt] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const risk = computeCustomerRisk(loan, activeYm);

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
      let dues: {month: string; amount: bigint}[] = [];
      let advanceP = 0n;
      const availForDueOrAdv = amtP - prinP;
      if (availForDueOrAdv < 0n) throw new Error('मुद्दल कपात एकूण रकमेपेक्षा जास्त असू शकत नाही.');
      if (sendToWallet) {
        advanceP = availForDueOrAdv;
      } else {
        const alloc = allocateDuesFifo(loan.duesByMonth, d.slice(0, 7), availForDueOrAdv);
        dues = alloc.dues;
        advanceP = alloc.remaining;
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
            dues,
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

  async function handleWalletApply() {
    await runAction(async () => {
      const d = validCalendarDate(payDate);
      const amtP = walletActionAmt.trim() ? parseRupeesStrict(walletActionAmt) : (loan.wallet <= loan.due ? loan.wallet : loan.due);
      if (amtP <= 0n || amtP > loan.wallet) throw new Error('वॉलेट शिल्लक अपुरी आहे.');
      const alloc = allocateDuesFifo(loan.duesByMonth, d.slice(0, 7), amtP);
      const prinPart = alloc.remaining;
      if (prinPart > loan.actualPrincipal) throw new Error('रक्कम एकूण मुद्दल व व्याजापेक्षा जास्त आहे.');
      const id = safeId('wapply');
      await onCommit([{
        id, date: d, kind: 'collect', loan: loan.id,
        effectiveMonth: prinPart > 0n ? d.slice(0, 7) : null,
        command: {id, date: d, kind: 'apply', amount: amtP, split: {dues: alloc.dues, principal: prinPart}}
      }]);
      setWalletActionAmt('');
      setMsg('वॉलेटमधील रक्कम हिशोबात जमा झाली.');
    });
  }

  async function handleWalletRefund() {
    await runAction(async () => {
      const d = validCalendarDate(payDate);
      const amtP = walletActionAmt.trim() ? parseRupeesStrict(walletActionAmt) : loan.wallet;
      if (amtP <= 0n || amtP > loan.wallet) throw new Error('वॉलेट परत रक्कम अवैध आहे.');
      const id = safeId('wref');
      await onCommit([{id, date: d, kind: 'collect', loan: loan.id, effectiveMonth: null, command: {id, date: d, kind: 'refund', amount: amtP, medium: payMedium}}]);
      setWalletActionAmt('');
      setMsg('वॉलेटमधील रक्कम परत केली.');
    });
  }

  async function handleCompoundPastDue() {
    await runAction(async () => {
      const d = validCalendarDate(payDate);
      const id = safeId('cmp');
      await onCommit([{id, date: d, kind: 'collect', loan: loan.id, effectiveMonth: d.slice(0, 7), command: {id, date: d, kind: 'compound'}}]);
      setMsg(`${d.slice(0, 7)} साठी मागील बाकी व्याज मुद्दलात चक्रवाढ झाले.`);
    });
  }

  async function handleForecloseCommit() {
    await runAction(async () => {
      const d = validCalendarDate(settleDate);
      const ym = d.slice(0, 7);
      const events: FinancialEvent[] = [];
      let remDues = loan.due;
      let remPrin = loan.actualPrincipal;
      let duesList = [...loan.duesByMonth];

      if (loan.wallet > 0n && remDues + remPrin > 0n) {
        const wBudget = loan.wallet <= remDues + remPrin ? loan.wallet : remDues + remPrin;
        const alloc = allocateDuesFifo(duesList, ym, wBudget);
        const wPrin = alloc.remaining <= remPrin ? alloc.remaining : remPrin;
        const wTotal = alloc.allocated + wPrin;
        if (wTotal > 0n) {
          const wid = safeId('setw');
          events.push({id: wid, date: d, kind: 'collect', loan: loan.id, effectiveMonth: wPrin > 0n ? ym : null, command: {id: wid, date: d, kind: 'apply', amount: wTotal, split: {dues: alloc.dues, principal: wPrin}}});
          remDues -= alloc.allocated;
          remPrin -= wPrin;
          duesList = duesList.map(x => {
            const used = alloc.dues.find(a => a.month === x.month)?.amount ?? 0n;
            return {month: x.month, due: x.due - used};
          }).filter(x => x.due > 0n);
        }
      }
      if (remDues + remPrin > 0n) {
        const alloc = allocateDuesFifo(duesList, ym, remDues);
        const totalCash = alloc.allocated + remPrin;
        const pid = safeId('setp');
        events.push({id: pid, date: d, kind: 'collect', loan: loan.id, effectiveMonth: remPrin > 0n ? ym : null, command: {id: pid, date: d, kind: 'payment', amount: totalCash, medium: payMedium, split: {dues: alloc.dues, principal: remPrin}, advance: 0n}});
      }
      if (events.length > 0) await onCommit(events);
      onSaveMeta({...loan.meta, closed: true});
      setMsg('खाते पूर्ण सेटलमेंटसह बंद केले.');
    });
  }

  function handleSaveContacts() {
    onSaveMeta({
      ...loan.meta,
      name: nameInput.trim() || loan.meta.name,
      mobile: mobInput.trim(),
      guarantor: guarInput.trim(),
      department: deptInput.trim(),
      note: noteInput
    });
    setEditProfile(false);
    setMsg('ग्राहक माहिती जतन झाली.');
  }

  async function handleDocUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6_000_000) {
      setErr('फाइल 6MB पेक्षा कमी असावी.');
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('FILE_READ_ERR'));
        reader.onload = () => {
          const raw = typeof reader.result === 'string' ? reader.result : '';
          if (!raw.startsWith('data:image/') || file.size <= 120_000) {
            resolve(raw);
            return;
          }
          const img = new Image();
          img.onload = () => {
            const maxDim = 900;
            const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(raw);
              return;
            }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.72));
          };
          img.onerror = () => resolve(raw);
          img.src = raw;
        };
        reader.readAsDataURL(file);
      });
      const doc: CustomerDocument = {
        id: safeId('doc'),
        name: docTitle.trim() || file.name,
        dataUrl,
        uploadedAt: todayIst()
      };
      onSaveMeta({...loan.meta, docs: [...(loan.meta.docs ?? []), doc]});
      setDocTitle('');
      setMsg(`कागदपत्र "${doc.name}" सुरक्षितपणे जतन झाले.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'फोटो अपलोड अयशस्वी');
    }
  }

  function handleDeleteDoc(docId: string) {
    onSaveMeta({...loan.meta, docs: (loan.meta.docs ?? []).filter(d => d.id !== docId)});
    setMsg('कागदपत्र हटवले.');
  }

  function handleSoftDelete() {
    onSaveMeta({...loan.meta, deleted: true, deletedAt: todayIst()});
    onBack();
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
          <div className="row">
            <strong>{loan.meta.name}</strong>
            <span className="pill">{loan.startDate}</span>
            <span className="badge" style={{borderColor: risk.color, color: risk.color}}>{risk.label} ({risk.score})</span>
            {loan.meta.guarantor && <span className="pill">जामीन: {loan.meta.guarantor}</span>}
            {loan.meta.closed && <span className="pill danger">बंद खाते</span>}
          </div>
          <div className="row">
            <button type="button" onClick={() => setEditProfile(v => !v)}>{editProfile ? 'बंद' : 'संपादित'}</button>
            <button type="button" className="danger" data-testid="btn-soft-delete-loan" onClick={handleSoftDelete}>रीसायकल बिन</button>
            <button type="button" onClick={onBack}>← यादीकडे</button>
          </div>
        </div>
        {editProfile && (
          <div className="form-grid">
            <div className="field"><label>ग्राहकाचे नाव</label><input value={nameInput} onChange={e => setNameInput(e.target.value)} /></div>
            <div className="field"><label>मोबाईल</label><input value={mobInput} onChange={e => setMobInput(e.target.value)} /></div>
            <div className="field"><label>जामीनदार</label><input value={guarInput} onChange={e => setGuarInput(e.target.value)} /></div>
            <div className="field"><label>विभाग</label><input value={deptInput} onChange={e => setDeptInput(e.target.value)} /></div>
            <div className="row" style={{alignItems: 'end'}}>
              <button type="button" className="primary" onClick={handleSaveContacts}>प्रोफाइल जतन करा</button>
            </div>
          </div>
        )}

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

          <div className="card stack">
            <strong>Advance Wallet ({formatInr(loan.wallet, hideAmounts)}) व चक्रवाढ</strong>
            <div className="row">
              <input
                style={{maxWidth: 180}}
                placeholder="वॉलेट रक्कम (ऐच्छिक)"
                value={walletActionAmt}
                onChange={e => setWalletActionAmt(e.target.value)}
              />
              <button type="button" data-testid="btn-wallet-apply" disabled={busy || loan.wallet === 0n} onClick={handleWalletApply}>
                वॉलेटमधून जमा (Apply)
              </button>
              <button type="button" data-testid="btn-wallet-refund" disabled={busy || loan.wallet === 0n} onClick={handleWalletRefund}>
                वॉलेट परत (Refund)
              </button>
              {loan.compoundEnabled && (
                <button type="button" data-testid="btn-compound-run" disabled={busy || loan.due === 0n} onClick={handleCompoundPastDue}>
                  मागील बाकी चक्रवाढ करा
                </button>
              )}
            </div>
          </div>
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
            <div className="row" style={{justifyContent: 'space-between'}}>
              <strong>नवीन वायदा जोडा</strong>
              <div className="row">
                <button type="button" onClick={() => setPromDate(shiftIsoDate(todayIst(), 1))}>+१ दिवस</button>
                <button type="button" data-testid="prom-preset-3d" onClick={() => setPromDate(shiftIsoDate(todayIst(), 3))}>+३ दिवस</button>
                <button type="button" onClick={() => setPromDate(shiftIsoDate(todayIst(), 7))}>+७ दिवस</button>
              </div>
            </div>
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
              <div className="row">
                <button
                  type="button"
                  onClick={() => onSaveMeta({
                    ...loan.meta,
                    promises: loan.meta.promises.map(x => x.id === p.id ? {...x, status: x.status === 'done' ? 'pending' : 'done'} : x)
                  })}
                >
                  {p.status === 'done' ? 'पूर्ण ✓' : 'पूर्ण करा'}
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => onSaveMeta({
                    ...loan.meta,
                    promises: loan.meta.promises.filter(x => x.id !== p.id)
                  })}
                >
                  हटवा
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'tools' && (() => {
        const pbFiltered = loan.events.filter(ev => {
          if (passbookTab === 'principal') return ev.kind === 'open-loan' || ev.kind === 'convert-udhaari' || ev.principalDelta !== 0n;
          if (passbookTab === 'interest') return ev.kind === 'assess' || ev.kind === 'collect' || ev.kind === 'terms';
          return true;
        });
        const qr = buildReceiptQr(prefs, loan.meta.name, loan.due > 0n ? loan.due : loan.monthInterest);
        return (
          <div className="stack">
            <div className="card stack" data-testid="passbook-card">
              <div className="row" style={{justifyContent: 'space-between'}}>
                <strong>ग्राहक पासबुक ({pbFiltered.length})</strong>
                <div className="row">
                  <button type="button" data-testid="btn-open-receipt" onClick={() => setShowReceiptModal(true)}>डिजिटल पावती + QR</button>
                  <button type="button" data-testid="btn-print-passbook" onClick={() => printHtmlA4(buildPassbookA4Html(loan, prefs, passbookTab))}>पासबुक PDF</button>
                  <button type="button" data-testid="btn-print-vachan" onClick={() => printHtmlA4(buildVachanChitthiA4Html(loan, prefs))}>वचनचिट्ठी</button>
                </div>
              </div>
              <div className="row">
                {([['all', 'सर्व'], ['principal', 'मुद्दल'], ['interest', 'व्याज/जमा']] as const).map(([tKey, tLbl]) => (
                  <button key={tKey} type="button" className={passbookTab === tKey ? 'active' : ''} onClick={() => setPassbookTab(tKey)}>{tLbl}</button>
                ))}
              </div>
              <div style={{overflowX: 'auto'}}>
                <table>
                  <thead><tr><th>तारीख</th><th>तपशील</th><th>रक्कम</th></tr></thead>
                  <tbody>
                    {[...pbFiltered].reverse().map(ev => (
                      <tr key={ev.id}>
                        <td>{ev.date}</td>
                        <td>{ev.label}</td>
                        <td>{formatInr(ev.amountPaise, hideAmounts)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card stack">
              <strong>खाते बंद (Foreclosure Quote व Settlement)</strong>
              <div className="form-grid">
                <div className="field">
                  <label>सेटलमेंट दिनांक ({activeYm} मधील)</label>
                  <input type="date" value={settleDate} onChange={e => setSettleDate(e.target.value)} />
                </div>
                <div className="field">
                  <label>सेटलमेंट पद्धत</label>
                  <select data-testid="fc-mode-select" value={settleMode} onChange={e => setSettleMode(e.target.value as 'proRata' | 'full')}>
                    <option value="proRata">दिवसांनुसार (Pro-Rata)</option>
                    <option value="full">पूर्ण महिना (Full Month)</option>
                  </select>
                </div>
              </div>
              {quote ? (
                <div className="grid">
                  <div className="card" style={{borderColor: settleMode === 'proRata' ? 'var(--accent)' : undefined}}>
                    <small>दिवसांनुसार (Pro-Rata · {quote.daysElapsed}/{quote.daysInMonth} दिवस)</small>
                    <div className="metric-val">{formatInr(quote.proRata.payable, hideAmounts)}</div>
                    <small style={{color: 'var(--muted)'}}>व्याज: {formatInr(quote.proRata.interest, hideAmounts)} · Wallet वजा: {formatInr(quote.proRata.walletApplied, hideAmounts)}</small>
                  </div>
                  <div className="card" style={{borderColor: settleMode === 'full' ? 'var(--accent)' : undefined}}>
                    <small>पूर्ण महिना सेटलमेंट</small>
                    <div className="metric-val">{formatInr(quote.full.payable, hideAmounts)}</div>
                    <small style={{color: 'var(--muted)'}}>व्याज: {formatInr(quote.full.interest, hideAmounts)} · Wallet वजा: {formatInr(quote.full.walletApplied, hideAmounts)}</small>
                  </div>
                </div>
              ) : (
                <p style={{color: 'var(--muted)'}}>कोटेशन पाहण्यासाठी {activeYm} महिन्यातील तारीख निवडा.</p>
              )}
              <div className="row">
                {!loan.meta.closed && (
                  <button type="button" className="primary" data-testid="btn-foreclose-commit" disabled={busy} onClick={handleForecloseCommit}>
                    पूर्ण सेटलमेंट जमा करून खाते बंद करा
                  </button>
                )}
                {quote && (
                  <a
                    href={`https://wa.me/${loan.meta.mobile ? '91' + loan.meta.mobile.replace(/\D/g, '').slice(-10) : ''}?text=${encodeURIComponent(`नमस्कार ${loan.meta.name}, ${settleDate} रोजी खाते बंद करण्यासाठी एकूण सेटलमेंट रक्कम ${formatInr(settleMode === 'full' ? quote.full.payable : quote.proRata.payable, false)} (${settleMode === 'full' ? 'पूर्ण महिना' : 'Pro-Rata'}) आहे. — ${prefs.bizName}`)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <button type="button" data-testid="btn-fc-wa-quote">WhatsApp कोटेशन ({settleMode === 'full' ? 'पूर्ण' : 'Pro-Rata'})</button>
                  </a>
                )}
                <button type="button" onClick={() => onSaveMeta({...loan.meta, closed: !loan.meta.closed})}>
                  {loan.meta.closed ? 'खाते पुन्हा सुरू करा' : 'फक्त बंद चिन्हांकित करा'}
                </button>
              </div>
            </div>

            <div className="card stack" data-testid="doc-vault-card">
              <strong>कागदपत्रे व फोटो Vault ({(loan.meta.docs ?? []).length})</strong>
              <div className="form-grid">
                <div className="field"><label>कागदपत्राचे नाव</label><input data-testid="doc-title-input" placeholder="उदा. आधार / करार पत्र" value={docTitle} onChange={e => setDocTitle(e.target.value)} /></div>
                <div className="field"><label>फोटो / दस्तऐवज निवडा</label><input data-testid="doc-file-input" type="file" accept="image/*" onChange={handleDocUpload} /></div>
              </div>
              {(loan.meta.docs ?? []).length > 0 && (
                <div className="grid">
                  {(loan.meta.docs ?? []).map(d => (
                    <div key={d.id} className="card stack" data-testid={`doc-item-${d.id}`}>
                      <img src={d.dataUrl} alt={d.name} style={{width: '100%', maxHeight: 110, objectFit: 'cover', borderRadius: 6, cursor: 'pointer'}} onClick={() => setPreviewDoc(d)} />
                      <div style={{fontSize: 12}}><strong>{d.name}</strong> · {d.uploadedAt}</div>
                      <div className="row">
                        <button type="button" onClick={() => setPreviewDoc(d)}>पहा</button>
                        <button type="button" className="danger" data-testid={`doc-del-${d.id}`} onClick={() => handleDeleteDoc(d.id)}>हटवा</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {previewDoc && (
              <div className="modal-backdrop" onClick={() => setPreviewDoc(null)}>
                <div className="modal-card stack" onClick={e => e.stopPropagation()}>
                  <div className="row" style={{justifyContent: 'space-between'}}>
                    <strong>{previewDoc.name}</strong>
                    <button type="button" onClick={() => setPreviewDoc(null)}>बंद</button>
                  </div>
                  <img src={previewDoc.dataUrl} alt={previewDoc.name} style={{width: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: 8}} />
                </div>
              </div>
            )}

            {showReceiptModal && (
              <div className="modal-backdrop" onClick={() => setShowReceiptModal(false)}>
                <div className="modal-card stack" data-testid="digital-receipt-modal" onClick={e => e.stopPropagation()}>
                  <div className="row" style={{justifyContent: 'space-between'}}>
                    <strong>डिजिटल पावती — {loan.meta.name}</strong>
                    <button type="button" onClick={() => setShowReceiptModal(false)}>बंद</button>
                  </div>
                  <div>सध्याचे मुद्दल: <strong>{formatInr(loan.actualPrincipal, hideAmounts)}</strong></div>
                  <div>बाकी व्याज: <strong>{formatInr(loan.due, hideAmounts)}</strong></div>
                  {qr.svgUrl ? (
                    <div className="stack" style={{alignItems: 'center'}}>
                      <img src={qr.svgUrl} alt="Offline UPI QR" data-testid="offline-upi-qr" style={{width: 180, height: 180, background: '#fff', padding: 8, borderRadius: 10}} />
                      <small style={{color: 'var(--muted)'}}>१००% ऑफलाइन UPI QR ({prefs.upiId})</small>
                    </div>
                  ) : (
                    <p style={{color: 'var(--warn)', margin: 0}}>UPI QR साठी सेटिंग्जमध्ये तुमचा UPI ID नोंदवा.</p>
                  )}
                  <div className="row">
                    <button
                      type="button"
                      className="primary"
                      data-testid="btn-receipt-png"
                      onClick={() => void downloadDigitalReceiptPng(prefs, loan, qr.svgUrl)}
                    >
                      पावती फोटो डाउनलोड (PNG)
                    </button>
                    <a
                      href={`https://wa.me/${loan.meta.mobile ? '91' + loan.meta.mobile.replace(/\D/g, '').slice(-10) : ''}?text=${encodeURIComponent(`नमस्कार ${loan.meta.name}, ${prefs.bizName} पावती: सध्याचे मुद्दल ${formatInr(loan.actualPrincipal, false)}, बाकी व्याज ${formatInr(loan.due, false)}.${prefs.upiId ? ` UPI ID: ${prefs.upiId}` : ''}`)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <button type="button">WhatsApp पावती संदेश</button>
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

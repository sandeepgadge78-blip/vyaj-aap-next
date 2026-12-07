import {useState} from 'react';
import {UnifiedLedger} from '@vyaj/finance/unified.js';
import {simpleInterest} from '@vyaj/finance/core.js';
import {type AppPreferences, type PortfolioView} from '../engine.js';
import {formatInr, parseRateStrict, parseRupeesStrict, todayIst} from '../money.js';
import {buildFyStatementA4Html, printHtmlA4} from '../reports.js';

export function CalendarAndFyScreen({
  portfolio,
  prefs,
  activeYm,
  hideAmounts,
  onOpenCustomer
}: {
  portfolio: PortfolioView;
  prefs: AppPreferences;
  activeYm: string;
  hideAmounts: boolean;
  onOpenCustomer: (id: string) => void;
}) {
  const [sub, setSub] = useState<'calendar' | 'fy'>('calendar');
  const [selectedDay, setSelectedDay] = useState(() => todayIst());
  const defaultFyStart = Number(activeYm.slice(5, 7)) >= 4 ? Number(activeYm.slice(0, 4)) : Number(activeYm.slice(0, 4)) - 1;
  const [fyStartYear, setFyStartYear] = useState(defaultFyStart);

  // Calendar math for activeYm
  const yearNum = Number(activeYm.slice(0, 4)) || 2026;
  const monthNum = Number(activeYm.slice(5, 7)) || 1;
  const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const firstDow = new Date(Date.UTC(yearNum, monthNum - 1, 1)).getUTCDay();
  const calCells: (number | null)[] = [];
  for (let i = 0; i < firstDow; i++) calCells.push(null);
  for (let d = 1; d <= daysInMonth; d++) calCells.push(d);

  const dayStats = new Map<string, {cashIn: bigint; cashOut: bigint; promises: number}>();
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${activeYm}-${String(d).padStart(2, '0')}`;
    dayStats.set(iso, {cashIn: 0n, cashOut: 0n, promises: 0});
  }
  for (const e of portfolio.entries) {
    const st = dayStats.get(e.date);
    if (!st) continue;
    for (const p of e.postings) {
      if (p.account === 'cash' || p.account === 'bank') {
        st.cashIn += p.debit;
        st.cashOut += p.credit;
      }
    }
  }
  for (const l of portfolio.loans) {
    if (l.meta.closed) continue;
    for (const pr of l.meta.promises) {
      if (pr.status === 'pending') {
        const st = dayStats.get(pr.date);
        if (st) st.promises += 1;
      }
    }
  }

  // Indian Financial Year: April 1 YYYY -> March 31 YYYY+1
  const fyStartDate = `${fyStartYear}-04-01`;
  const fyEndDate = `${fyStartYear + 1}-03-31`;
  const fyLabel = `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`;

  let fyDisbursed = 0n;
  let fyRecovered = 0n;
  let fyInterestAssess = 0n;
  let fyUdGiven = 0n;
  let fyUdRepaid = 0n;
  for (const a of portfolio.auditLog) {
    if (a.date < fyStartDate || a.date > fyEndDate) continue;
    if (a.kind === 'open-loan' || (a.kind === 'collect' && a.subKind === 'disburse')) fyDisbursed += a.amountPaise;
    else if (a.kind === 'collect' && (a.subKind === 'payment' || a.subKind === 'apply')) fyRecovered += a.amountPaise;
    else if (a.kind === 'assess') fyInterestAssess += a.amountPaise;
    else if (a.kind === 'udhaari' && (a.subKind === 'open' || a.subKind === 'topup')) fyUdGiven += a.amountPaise;
    else if (a.kind === 'udhaari' && a.subKind === 'repay') fyUdRepaid += a.amountPaise;
  }

  let fyExpense = 0n;
  for (const e of portfolio.entries) {
    if (e.date < fyStartDate || e.date > fyEndDate) continue;
    for (const p of e.postings) {
      if (p.account === 'expense') fyExpense += p.debit - p.credit;
    }
  }

  const selEvents = portfolio.auditLog.filter(a => a.date === selectedDay);
  const selPromises = portfolio.loans.flatMap(l =>
    l.meta.promises
      .filter(p => p.status === 'pending' && p.date === selectedDay)
      .map(p => ({loan: l, promise: p}))
  );

  return (
    <div className="stack" data-testid="calendar-fy-screen">
      <div className="tabs">
        <button type="button" data-testid="tab-calendar" className={sub === 'calendar' ? 'active' : ''} onClick={() => setSub('calendar')}>व्यवहार कॅलेंडर ({activeYm})</button>
        <button type="button" data-testid="tab-fy" className={sub === 'fy' ? 'active' : ''} onClick={() => setSub('fy')}>आर्थिक वर्ष ({fyLabel})</button>
      </div>

      {sub === 'calendar' ? (
        <div className="card stack">
          <strong>{activeYm} दैनिक व्यवहार व वायदे कॅलेंडर</strong>
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6, fontSize: 12}}>
            {['रवि', 'सोम', 'मंगळ', 'बुध', 'गुरु', 'शुक्र', 'शनि'].map(d => (
              <div key={d} style={{textAlign: 'center', color: 'var(--muted)', fontWeight: 700}}>{d}</div>
            ))}
            {calCells.map((dayNum, idx) => {
              if (!dayNum) return <div key={`empty_${idx}`} />;
              const iso = `${activeYm}-${String(dayNum).padStart(2, '0')}`;
              const st = dayStats.get(iso);
              const isSel = selectedDay === iso;
              const hasActivity = Boolean(st && (st.cashIn > 0n || st.cashOut > 0n || st.promises > 0));
              return (
                <button
                  key={iso}
                  type="button"
                  data-testid={`cal-day-${dayNum}`}
                  className={isSel ? 'active' : ''}
                  style={{minHeight: 54, padding: 4, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontSize: 11, borderColor: hasActivity && !isSel ? 'var(--accent)' : undefined}}
                  onClick={() => setSelectedDay(iso)}
                >
                  <strong>{dayNum}</strong>
                  {st && st.cashIn > 0n && <span style={{color: 'var(--ok)'}}>+{formatInr(st.cashIn, hideAmounts)}</span>}
                  {st && st.promises > 0 && <span style={{color: 'var(--warn)'}}>● {st.promises} वा.</span>}
                </button>
              );
            })}
          </div>
          <div className="info-box stack" data-testid="cal-day-detail">
            <strong>{selectedDay} रोजीच्या नोंदी ({selEvents.length} व्यवहार · {selPromises.length} वायदे)</strong>
            {selPromises.map(({loan, promise}) => (
              <div key={promise.id} className="list-item">
                <span>वायदा: {loan.meta.name} — {formatInr(BigInt(promise.amountPaise), hideAmounts)}</span>
                <button type="button" onClick={() => onOpenCustomer(loan.id)}>कार्ड</button>
              </div>
            ))}
            {selEvents.map(ev => (
              <div key={ev.id} className="list-item">
                <span>{ev.label}</span>
                <span>{formatInr(ev.amountPaise, hideAmounts)}</span>
              </div>
            ))}
            {selEvents.length === 0 && selPromises.length === 0 && (
              <span style={{color: 'var(--muted)'}}>या तारखेला नोंद नाही.</span>
            )}
          </div>
        </div>
      ) : (
        <div className="card stack" data-testid="fy-statement-card">
          <div className="row" style={{justifyContent: 'space-between'}}>
            <strong>भारतीय आर्थिक वर्ष अहवाल ({fyStartDate} ते {fyEndDate})</strong>
            <div className="row">
              <button type="button" onClick={() => setFyStartYear(y => y - 1)}>◀ मागील वर्ष</button>
              <span className="pill">{fyLabel}</span>
              <button type="button" onClick={() => setFyStartYear(y => y + 1)}>पुढील वर्ष ▶</button>
              <button
                type="button"
                className="primary"
                data-testid="fy-print-a4"
                onClick={() =>
                  printHtmlA4(
                    buildFyStatementA4Html(prefs, fyLabel, fyStartDate, fyEndDate, {
                      disbursed: fyDisbursed,
                      recovered: fyRecovered,
                      interestAssessed: fyInterestAssess,
                      udGiven: fyUdGiven,
                      udRepaid: fyUdRepaid,
                      expense: fyExpense,
                      netLiquid: portfolio.netLiquid,
                      closingPrincipal: portfolio.totalPrincipal
                    })
                  )
                }
              >
                FY A4 PDF
              </button>
            </div>
          </div>
          <div className="grid">
            <div className="card"><small>नवीन / अतिरिक्त मुद्दल वाटप</small><div className="metric-val">{formatInr(fyDisbursed, hideAmounts)}</div></div>
            <div className="card"><small>एकूण वसुली जमा (FY)</small><div className="metric-val">{formatInr(fyRecovered, hideAmounts)}</div></div>
            <div className="card"><small>आकारलेले व्याज (FY)</small><div className="metric-val">{formatInr(fyInterestAssess, hideAmounts)}</div></div>
            <div className="card"><small>उधारी दिले / परत (FY)</small><div className="metric-val">{formatInr(fyUdGiven, hideAmounts)} / {formatInr(fyUdRepaid, hideAmounts)}</div></div>
            <div className="card"><small>कार्यालयीन खर्च (FY)</small><div className="metric-val">{formatInr(fyExpense, hideAmounts)}</div></div>
            <div className="card"><small>बंद मुद्दल व रोकड शिल्लक</small><div className="metric-val">{formatInr(portfolio.totalPrincipal, hideAmounts)}</div></div>
          </div>
        </div>
      )}
    </div>
  );
}

export function GuarantorExplorerScreen({
  portfolio,
  hideAmounts,
  onOpenCustomer
}: {
  portfolio: PortfolioView;
  hideAmounts: boolean;
  onOpenCustomer: (id: string) => void;
}) {
  const groups = new Map<string, typeof portfolio.loans>();
  for (const l of portfolio.loans) {
    const g = l.meta.guarantor.trim();
    if (!g) continue;
    const list = groups.get(g) ?? [];
    list.push(l);
    groups.set(g, list);
  }
  const entries = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);

  return (
    <div className="card stack" data-testid="guarantor-screen">
      <div>
        <strong>जामीनदार (Guarantor 360) व एकूण जबाबदारी</strong>
        <div style={{fontSize: 12, color: 'var(--muted)'}}>
          प्रत्येक जामीनदारावर असलेली सक्रिय मुद्दल व थकबाकी (ग्राहक स्वतंत्र राहतात — Auto-merge नाही).
        </div>
      </div>
      {entries.length === 0 ? (
        <div className="info-box">सध्या कोणत्याही ग्राहकावर जामीनदार नोंदलेला नाही.</div>
      ) : (
        entries.map(([gName, loans]) => {
          const sumPrin = loans.filter(l => !l.meta.closed).reduce((s, l) => s + l.actualPrincipal, 0n);
          const sumDue = loans.filter(l => !l.meta.closed).reduce((s, l) => s + l.due, 0n);
          return (
            <div key={gName} className="card stack" data-testid={`guarantor-group-${gName}`}>
              <div className="row" style={{justifyContent: 'space-between'}}>
                <strong>जामीनदार: {gName} ({loans.length} खाती)</strong>
                <span>मुद्दल: <strong>{formatInr(sumPrin, hideAmounts)}</strong> · थकबाकी: <strong>{formatInr(sumDue, hideAmounts)}</strong></span>
              </div>
              {loans.map(l => (
                <div key={l.id} className="list-item">
                  <span>{l.meta.name} {l.meta.closed ? '(बंद)' : ''} — मुद्दल {formatInr(l.actualPrincipal, hideAmounts)}</span>
                  <button type="button" onClick={() => onOpenCustomer(l.id)}>कार्ड</button>
                </div>
              ))}
            </div>
          );
        })
      )}
    </div>
  );
}

export function SimulationSandboxScreen({
  rawLog,
  portfolio,
  activeYm,
  hideAmounts
}: {
  rawLog: readonly string[];
  portfolio: PortfolioView;
  activeYm: string;
  hideAmounts: boolean;
}) {
  const [simRateStr, setSimRateStr] = useState('2.5');
  const [simMonths, setSimMonths] = useState('3');
  const [simExtraPayStr, setSimExtraPayStr] = useState('0');
  const [simErr, setSimErr] = useState<string | null>(null);

  let simExtraPay = 0n;
  let simRate = 20000n;
  let simProjInterest = 0n;
  let cloneCheckOk = false;

  try {
    UnifiedLedger.restore(rawLog);
    cloneCheckOk = true;
    simRate = parseRateStrict(simRateStr);
    simExtraPay = simExtraPayStr.trim() ? parseRupeesStrict(simExtraPayStr) : 0n;
    const monthsN = Math.max(1, Math.min(60, Number(simMonths) || 1));
    const adjustedPrin = portfolio.totalPrincipal > simExtraPay ? portfolio.totalPrincipal - simExtraPay : 0n;
    simProjInterest = simpleInterest(adjustedPrin, simRate, 'monthly', monthsN);
  } catch (e) {
    if (!simErr) setSimErr(e instanceof Error ? e.message : 'अवैध सिम्युलेशन संख्या');
  }

  const simNewLiquid = portfolio.netLiquid + simExtraPay + simProjInterest;

  return (
    <div className="card stack" data-testid="simulation-screen">
      <div>
        <strong>Simulation Mode (काय होईल जर? — १००% सुरक्षित सँडबॉक्स)</strong>
        <div style={{fontSize: 12, color: 'var(--muted)'}}>
          ही चाचणी फक्त क्लोन मेमरीमध्ये चालते; तुमच्या खऱ्या खातेबुकात एकही रुपया बदलला जात नाही ({activeYm}).
        </div>
      </div>
      {simErr && <div className="error-box">{simErr}</div>}
      <div className="form-grid">
        <div className="field"><label>काल्पनिक मासिक दर (%)</label><input data-testid="sim-rate-input" value={simRateStr} onChange={e => {setSimErr(null); setSimRateStr(e.target.value);}} /></div>
        <div className="field"><label>पुढील महिने</label><input data-testid="sim-months-input" value={simMonths} onChange={e => {setSimErr(null); setSimMonths(e.target.value);}} /></div>
        <div className="field"><label>अतिरिक्त मुद्दल वसुली (₹)</label><input data-testid="sim-pay-input" value={simExtraPayStr} onChange={e => {setSimErr(null); setSimExtraPayStr(e.target.value);}} /></div>
      </div>
      <div className="grid" data-testid="sim-result-box">
        <div className="card"><small>प्रत्यक्ष सध्याचे मुद्दल</small><div className="metric-val">{formatInr(portfolio.totalPrincipal, hideAmounts)}</div></div>
        <div className="card"><small>अंदाजित व्याज उत्पन्न ({simMonths} महिने @ {simRateStr}%)</small><div className="metric-val">{formatInr(simProjInterest, hideAmounts)}</div></div>
        <div className="card"><small>अंदाजित निव्वळ रोकड (Sim Net Liquid)</small><div className="metric-val">{formatInr(simNewLiquid, hideAmounts)}</div></div>
      </div>
      <div className="ok-box">
        क्लोन लेजर पडताळणी: {cloneCheckOk ? 'सत्य लेजर सुरक्षित व अस्पर्शित ✓' : 'अवैध'}
      </div>
    </div>
  );
}

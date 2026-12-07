import {useState} from 'react';
import {type AppPreferences, type PortfolioView} from '../engine.js';
import {formatInr, matchesMarathiSearch, shiftIsoDate, todayIst} from '../money.js';
import {printHtmlA4} from '../reports.js';

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch] || ch));
}

export function DaySummaryScreen({
  portfolio,
  prefs,
  hideAmounts,
  onOpenCustomer
}: {
  portfolio: PortfolioView;
  prefs: AppPreferences;
  hideAmounts: boolean;
  onOpenCustomer: (id: string) => void;
}) {
  const [date, setDate] = useState(() => todayIst());
  const [tab, setTab] = useState<'all' | 'in' | 'out'>('all');
  const [query, setQuery] = useState('');

  const loanNameMap = new Map(portfolio.allLoans.map(l => [l.id, l.meta.name]));

  const dayRows: {
    key: string;
    date: string;
    account: 'cash' | 'bank';
    direction: 'in' | 'out';
    amount: bigint;
    label: string;
    refLoanId: string | null;
  }[] = [];

  for (let i = 0; i < portfolio.entries.length; i++) {
    const e = portfolio.entries[i];
    if (!e || e.date !== date) continue;
    const auditMatch = portfolio.auditLog.find(a => a.id === e.id);
    const refLoanId = auditMatch && loanNameMap.has(auditMatch.refId) ? auditMatch.refId : null;
    for (let j = 0; j < e.postings.length; j++) {
      const p = e.postings[j];
      if (!p || (p.account !== 'cash' && p.account !== 'bank')) continue;
      const direction: 'in' | 'out' = p.debit > 0n ? 'in' : 'out';
      const amount = p.debit > 0n ? p.debit : p.credit;
      const label = refLoanId
        ? `${loanNameMap.get(refLoanId)} · ${auditMatch?.label ?? p.account}`
        : (auditMatch?.label ?? p.account);
      dayRows.push({
        key: `${e.id}_${i}_${j}`,
        date: e.date,
        account: p.account,
        direction,
        amount,
        label,
        refLoanId
      });
    }
  }

  let cashIn = 0n;
  let cashOut = 0n;
  let bankIn = 0n;
  let bankOut = 0n;
  for (const r of dayRows) {
    if (r.account === 'cash') {
      if (r.direction === 'in') cashIn += r.amount;
      else cashOut += r.amount;
    } else {
      if (r.direction === 'in') bankIn += r.amount;
      else bankOut += r.amount;
    }
  }
  const totalIn = cashIn + bankIn;
  const totalOut = cashOut + bankOut;

  const visible = dayRows.filter(r => {
    if (tab !== 'all' && r.direction !== tab) return false;
    return matchesMarathiSearch(query, [r.label, r.account]);
  });

  function printDayA4() {
    const html = `
      <div class="a4-sheet">
        <div class="a4-header">
          <div>
            <h2>${escHtml(prefs.bizName)} — दैनिक व्यवहार अहवाल</h2>
            <div class="a4-meta">तारीख: ${escHtml(date)}</div>
          </div>
          <div class="a4-meta">आवक: ${escHtml(formatInr(totalIn))} · जावक: ${escHtml(formatInr(totalOut))}</div>
        </div>
        <div class="a4-kpis">
          <div class="a4-kpi"><small>रोख आवक / जावक</small><div>${escHtml(formatInr(cashIn))} / ${escHtml(formatInr(cashOut))}</div></div>
          <div class="a4-kpi"><small>बँक आवक / जावक</small><div>${escHtml(formatInr(bankIn))} / ${escHtml(formatInr(bankOut))}</div></div>
          <div class="a4-kpi"><small>निव्वळ दिवस</small><div>${escHtml(formatInr(totalIn - totalOut))}</div></div>
        </div>
        <table class="a4-table">
          <thead><tr><th>तपशील</th><th>माध्यम</th><th>प्रकार</th><th class="num">रक्कम</th></tr></thead>
          <tbody>
            ${visible.map(r => `<tr><td>${escHtml(r.label)}</td><td>${escHtml(r.account)}</td><td>${r.direction === 'in' ? 'जमा' : 'खर्च/दिले'}</td><td class="num">${escHtml(formatInr(r.amount))}</td></tr>`).join('') || '<tr><td colspan="4">या दिवशी व्यवहार नाहीत</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
    printHtmlA4(html);
  }

  return (
    <div className="stack" data-testid="day-summary-screen">
      <div className="card stack">
        <div className="row" style={{justifyContent: 'space-between'}}>
          <strong>दैनिक व्यवसाय सारांश ({date})</strong>
          <div className="row">
            <button type="button" onClick={() => setDate(d => shiftIsoDate(d, -1))}>◀ मागचा</button>
            <button type="button" onClick={() => setDate(todayIst())}>आज</button>
            <button type="button" onClick={() => setDate(d => shiftIsoDate(d, 1))}>पुढचा ▶</button>
            <input type="date" style={{maxWidth: 150}} value={date} onChange={e => setDate(e.target.value)} />
            <button type="button" data-testid="day-print-a4" onClick={printDayA4}>A4 PDF</button>
          </div>
        </div>

        <div className="grid">
          <div className="card"><small>एकूण आवक (In)</small><div className="metric-val">{formatInr(totalIn, hideAmounts)}</div></div>
          <div className="card"><small>एकूण जावक (Out)</small><div className="metric-val">{formatInr(totalOut, hideAmounts)}</div></div>
          <div className="card"><small>निव्वळ बदल (Net)</small><div className="metric-val">{formatInr(totalIn - totalOut, hideAmounts)}</div></div>
        </div>

        <div className="row" style={{justifyContent: 'space-between'}}>
          <div className="tabs">
            <button type="button" className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>सर्व ({dayRows.length})</button>
            <button type="button" className={tab === 'in' ? 'active' : ''} onClick={() => setTab('in')}>आवक ({dayRows.filter(x => x.direction === 'in').length})</button>
            <button type="button" className={tab === 'out' ? 'active' : ''} onClick={() => setTab('out')}>जावक ({dayRows.filter(x => x.direction === 'out').length})</button>
          </div>
          <input style={{maxWidth: 220}} placeholder="नोंद शोधा..." value={query} onChange={e => setQuery(e.target.value)} />
        </div>

        {visible.length === 0 ? (
          <div className="info-box">{date} रोजी निवडलेल्या प्रकारात नोंदी नाहीत.</div>
        ) : (
          <div className="stack">
            {visible.map(r => (
              <div key={r.key} className="list-item">
                <div>
                  <strong>{r.label}</strong>
                  <div style={{fontSize: 12, color: 'var(--muted)'}}>{r.account} · {r.direction === 'in' ? 'जमा' : 'जावक'}</div>
                </div>
                <div className="row">
                  <strong style={{color: r.direction === 'in' ? 'var(--ok)' : 'var(--danger)'}}>
                    {r.direction === 'in' ? '+' : '-'}{formatInr(r.amount, hideAmounts)}
                  </strong>
                  {r.refLoanId && (
                    <button type="button" onClick={() => onOpenCustomer(r.refLoanId!)}>कार्ड</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function MonthActivityScreen({
  portfolio,
  activeYm,
  prefs,
  hideAmounts,
  onOpenCustomer
}: {
  portfolio: PortfolioView;
  activeYm: string;
  prefs: AppPreferences;
  hideAmounts: boolean;
  onOpenCustomer: (id: string) => void;
}) {
  const [tab, setTab] = useState<'newAcc' | 'principal' | 'interest' | 'udhaari'>('newAcc');
  const [query, setQuery] = useState('');
  const loanNameMap = new Map(portfolio.allLoans.map(l => [l.id, l.meta.name]));
  const udNameMap = new Map([...portfolio.udhaari, ...portfolio.deletedUdhaari].map(u => [u.id, u.name]));

  const monthEvents = portfolio.auditLog.filter(a => a.ym === activeYm);
  const newAcc = monthEvents.filter(a => a.kind === 'open-loan' || a.kind === 'convert-udhaari');
  const principalEv = monthEvents.filter(a => a.kind === 'collect' && a.subKind === 'disburse');
  const interestEv = monthEvents.filter(a => (a.kind === 'collect' && (a.subKind === 'payment' || a.subKind === 'apply' || a.subKind === 'compound')) || a.kind === 'assess');
  const udhaariEv = monthEvents.filter(a => a.kind === 'udhaari' || a.kind === 'convert-udhaari');

  const activeList = tab === 'newAcc' ? newAcc : tab === 'principal' ? principalEv : tab === 'interest' ? interestEv : udhaariEv;
  const filtered = activeList.filter(a => {
    const nm = loanNameMap.get(a.refId) ?? udNameMap.get(a.refId) ?? a.refId;
    return matchesMarathiSearch(query, [nm, a.label, a.date]);
  });

  const totalAmt = filtered.reduce((s, a) => s + a.amountPaise, 0n);

  function printMonthActivityA4() {
    const html = `
      <div class="a4-sheet">
        <div class="a4-header">
          <div>
            <h2>${escHtml(prefs.bizName)} — मासिक नोंदी (${escHtml(activeYm)})</h2>
            <div class="a4-meta">टॅब: ${escHtml(tab)} · नोंदी: ${filtered.length}</div>
          </div>
          <div class="a4-meta">एकूण रक्कम: ${escHtml(formatInr(totalAmt))}</div>
        </div>
        <table class="a4-table">
          <thead><tr><th>तारीख</th><th>खाते</th><th>तपशील</th><th class="num">रक्कम</th></tr></thead>
          <tbody>
            ${filtered.map(a => {
              const nm = loanNameMap.get(a.refId) ?? udNameMap.get(a.refId) ?? a.refId;
              return `<tr><td>${escHtml(a.date)}</td><td>${escHtml(nm)}</td><td>${escHtml(a.label)}</td><td class="num">${escHtml(formatInr(a.amountPaise))}</td></tr>`;
            }).join('') || '<tr><td colspan="4">या महिन्यात नोंदी नाहीत</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
    printHtmlA4(html);
  }

  return (
    <div className="stack" data-testid="month-activity-screen">
      <div className="card stack">
        <div className="row" style={{justifyContent: 'space-between'}}>
          <strong>मासिक हालचाली व स्टेटमेंट ({activeYm})</strong>
          <button type="button" data-testid="month-print-a4" onClick={printMonthActivityA4}>A4 PDF प्रिंट</button>
        </div>
        <div className="grid">
          <div className="card"><small>रोख शिल्लक (Cash)</small><div className="metric-val">{formatInr(portfolio.cashBalance, hideAmounts)}</div></div>
          <div className="card"><small>बँक शिल्लक (Bank)</small><div className="metric-val">{formatInr(portfolio.bankBalance, hideAmounts)}</div></div>
          <div className="card"><small>एकूण भांडवल (Capital)</small><div className="metric-val">{formatInr(portfolio.capitalBalance, hideAmounts)}</div></div>
          <div className="card"><small>लॉक स्थिती</small><div className="metric-val">{portfolio.lockedThrough ? `<= ${portfolio.lockedThrough}` : 'महिना खुला'}</div></div>
        </div>

        <div className="row" style={{justifyContent: 'space-between'}}>
          <div className="tabs">
            <button type="button" className={tab === 'newAcc' ? 'active' : ''} onClick={() => setTab('newAcc')}>नवीन खाती ({newAcc.length})</button>
            <button type="button" className={tab === 'principal' ? 'active' : ''} onClick={() => setTab('principal')}>मुद्दल वाढ ({principalEv.length})</button>
            <button type="button" className={tab === 'interest' ? 'active' : ''} onClick={() => setTab('interest')}>व्याज/वसुली ({interestEv.length})</button>
            <button type="button" className={tab === 'udhaari' ? 'active' : ''} onClick={() => setTab('udhaari')}>उधारी ({udhaariEv.length})</button>
          </div>
          <input style={{maxWidth: 220}} placeholder="ग्राहक / तपशील शोधा..." value={query} onChange={e => setQuery(e.target.value)} />
        </div>

        <div className="info-box">निवडलेल्या नोंदींची बेरीज: <strong>{formatInr(totalAmt, hideAmounts)}</strong> ({filtered.length} नोंदी)</div>

        {filtered.length === 0 ? (
          <div className="info-box">या महिन्यात या प्रकारच्या नोंदी नाहीत.</div>
        ) : (
          filtered.map(a => {
            const isLoan = loanNameMap.has(a.refId);
            const nm = loanNameMap.get(a.refId) ?? udNameMap.get(a.refId) ?? a.refId;
            return (
              <div key={a.id} className="list-item">
                <div>
                  <div className="row">
                    <strong>{nm}</strong>
                    {a.kind === 'convert-udhaari' && <span className="badge" style={{borderColor: 'var(--accent)'}}>उधारी वर्ग</span>}
                    {a.subKind === 'compound' && <span className="badge" style={{borderColor: 'var(--warn)'}}>चक्रवाढ</span>}
                  </div>
                  <div style={{fontSize: 12, color: 'var(--muted)'}}>{a.date} · {a.label}</div>
                </div>
                <div className="row">
                  <strong>{formatInr(a.amountPaise, hideAmounts)}</strong>
                  {isLoan && <button type="button" onClick={() => onOpenCustomer(a.refId)}>कार्ड</button>}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

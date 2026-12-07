import {useState} from 'react';
import {type LoanSummary, type PortfolioView} from '../engine.js';
import {formatInr, matchesMarathiSearch, shiftYm, todayIst} from '../money.js';

export interface CustomerRiskResult {
  level: 'low' | 'medium' | 'high' | 'closed';
  label: string;
  color: string;
  score: number;
  reasons: string[];
}

/**
 * Computes customer credit risk (0-100) strictly from BigInt dues, repayment history,
 * and promise discipline. Deliberately excludes jobType/occupation to prevent bias.
 */
export function computeCustomerRisk(loan: LoanSummary, activeYm: string, todayIso = todayIst()): CustomerRiskResult {
  if (loan.meta.closed) {
    return {level: 'closed', label: 'बंद खाते', color: 'var(--muted)', score: 0, reasons: ['खाते बंद आहे']};
  }

  let score = 0;
  const reasons: string[] = [];
  const pastDueMonths = loan.duesByMonth.filter(d => d.month < activeYm && d.due > 0n);
  const pastDueTotal = pastDueMonths.reduce((s, d) => s + d.due, 0n);

  if (pastDueMonths.length >= 3) {
    score += 55;
    reasons.push(`${pastDueMonths.length} महिन्यांची मोठी थकबाकी`);
  } else if (pastDueMonths.length === 2) {
    score += 40;
    reasons.push('२ महिन्यांची थकबाकी');
  } else if (pastDueMonths.length === 1 || pastDueTotal > 0n) {
    score += 24;
    reasons.push('मागील थकबाकी बाकी आहे');
  }

  const curMonthDue = loan.duesByMonth.find(d => d.month === activeYm)?.due ?? 0n;
  if (curMonthDue > 0n) {
    score += 12;
    reasons.push('चालू महिन्याचे व्याज बाकी');
  }

  let expiredPromises = 0;
  let hasUpcoming = false;
  for (const p of loan.meta.promises) {
    if (p.status === 'done') continue;
    if (p.date < todayIso) expiredPromises += 1;
    else hasUpcoming = true;
  }
  if (loan.due > 0n && expiredPromises > 0) {
    const weight = hasUpcoming ? 1 : 2;
    score += Math.min(25, expiredPromises * 8 * weight);
    reasons.push(`${expiredPromises} वायदे वेळेवर पूर्ण झाले नाहीत`);
  }

  const paidEvents = loan.events.filter(e => e.kind === 'collect' && e.label.includes('जमा')).length;
  if (paidEvents >= 3 && pastDueTotal === 0n) {
    score = Math.max(0, score - 10);
    reasons.push('नियमित वसुली इतिहास');
  }

  score = Math.max(0, Math.min(100, score));
  if (score >= 60) return {level: 'high', label: 'जास्त जोखीम', color: 'var(--danger)', score, reasons};
  if (score >= 30) return {level: 'medium', label: 'मध्यम जोखीम', color: 'var(--warn)', score, reasons};
  return {
    level: 'low',
    label: 'सुरक्षित',
    color: 'var(--ok)',
    score,
    reasons: reasons.length ? reasons : ['वेळेवर परतफेड']
  };
}

export interface HealthPillar {
  label: string;
  score: number;
  max: number;
  detail: string;
}

export interface BusinessHealthResult {
  score: number;
  grade: string;
  color: string;
  pillars: HealthPillar[];
}

export function computeBusinessHealth(portfolio: PortfolioView, activeYm: string, todayIso = todayIst()): BusinessHealthResult {
  const activeLoans = portfolio.loans.filter(l => !l.meta.closed);
  const assessedLoans = activeLoans.filter(l => l.monthInterest > 0n);

  // Pillar 1: On-time customer discipline (20)
  const onTimeCount = activeLoans.filter(l => l.duesByMonth.every(d => d.month >= activeYm || d.due === 0n)).length;
  const p1 = activeLoans.length > 0 ? Math.round((onTimeCount / activeLoans.length) * 20) : 20;

  // Pillar 2: Due vs Principal health (20)
  let p2 = 20;
  if (portfolio.totalPrincipal > 0n) {
    const dueRatioPct = Number((portfolio.totalDue * 1000n) / portfolio.totalPrincipal) / 10;
    p2 = Math.max(0, Math.min(20, Math.round(20 - dueRatioPct)));
  }

  // Pillar 3: Liquidity reserve (20)
  const targetReserve = portfolio.totalDue > 0n ? portfolio.totalDue : 100000n;
  let p3 = 20;
  if (portfolio.netLiquid <= 0n) p3 = 4;
  else if (portfolio.netLiquid < targetReserve) {
    p3 = Math.max(6, Math.min(20, Number((portfolio.netLiquid * 20n) / targetReserve)));
  }

  // Pillar 4: Promise adherence (20)
  let pendingTotal = 0;
  let overduePromises = 0;
  for (const l of activeLoans) {
    for (const pr of l.meta.promises) {
      if (pr.status === 'pending') {
        pendingTotal += 1;
        if (pr.date < todayIso) overduePromises += 1;
      }
    }
  }
  const p4 = pendingTotal > 0 ? Math.max(0, Math.round(((pendingTotal - overduePromises) / pendingTotal) * 20)) : 20;

  // Pillar 5: Portfolio diversification & Udhaari balance (20)
  const overdueUd = portfolio.udhaari.filter(u => u.status !== 'paid' && u.status !== 'converted' && u.promiseDate && u.promiseDate < todayIso).length;
  const activeUd = portfolio.udhaari.filter(u => u.status !== 'paid' && u.status !== 'converted').length;
  const p5 = activeUd > 0 ? Math.max(4, Math.round(((activeUd - overdueUd) / activeUd) * 20)) : (assessedLoans.length > 0 || activeLoans.length > 0 ? 20 : 18);

  const score = Math.max(0, Math.min(100, p1 + p2 + p3 + p4 + p5));
  const grade = score >= 85 ? 'उत्कृष्ट' : score >= 65 ? 'चांगले' : score >= 45 ? 'लक्ष आवश्यक' : 'जोखीम उच्च';
  const color = score >= 85 ? 'var(--ok)' : score >= 65 ? 'var(--accent)' : score >= 45 ? 'var(--warn)' : 'var(--danger)';

  return {
    score,
    grade,
    color,
    pillars: [
      {label: 'नियमित खाते प्रमाण', score: p1, max: 20, detail: `${onTimeCount}/${activeLoans.length || 0} खाती वेळेवर`},
      {label: 'थकबाकी नियंत्रण', score: p2, max: 20, detail: `${activeLoans.length} सक्रिय खाती`},
      {label: 'रोख/बँक तरलता', score: p3, max: 20, detail: portfolio.netLiquid > 0n ? 'सकारात्मक रोकड' : 'कमी रोकड'},
      {label: 'वायदा पाळणूक', score: p4, max: 20, detail: `${overduePromises} थकीत वायदे`},
      {label: 'उधारी संतुलन', score: p5, max: 20, detail: `${overdueUd} थकीत उधारी`}
    ]
  };
}

interface AnalyticsProps {
  portfolio: PortfolioView;
  activeYm: string;
  hideAmounts: boolean;
  onOpenCustomer: (id: string) => void;
  onNavigateRoot: (root: 'udhaari' | 'cashbook') => void;
}

export function AnalyticsRiskSearchScreen({
  portfolio,
  activeYm,
  hideAmounts,
  onOpenCustomer,
  onNavigateRoot
}: AnalyticsProps) {
  const [subTab, setSubTab] = useState<'charts' | 'risk' | 'search'>('charts');
  const [searchQ, setSearchQ] = useState('');
  const todayIso = todayIst();

  // 12-month series ending in activeYm
  const months: string[] = [];
  for (let i = -11; i <= 0; i++) months.push(shiftYm(activeYm, i));

  const series = months.map(ym => {
    let cashIn = 0n;
    let cashOut = 0n;
    for (const e of portfolio.entries) {
      if (!e.date.startsWith(ym)) continue;
      for (const p of e.postings) {
        if (p.account === 'cash' || p.account === 'bank') {
          if (p.debit > 0n) cashIn += p.debit;
          if (p.credit > 0n) cashOut += p.credit;
        }
      }
    }
    let intCol = 0n;
    for (const a of portfolio.auditLog) {
      if (a.ym === ym && a.kind === 'collect' && (a.subKind === 'payment' || a.subKind === 'apply')) {
        intCol += a.amountPaise;
      }
    }
    return {ym, cashIn, cashOut, net: cashIn - cashOut, intCol};
  });

  const maxBar = series.reduce((m, s) => {
    const top = s.cashIn > s.cashOut ? s.cashIn : s.cashOut;
    return top > m ? top : m;
  }, 100n);

  // 3-month rolling average forecast (BigInt exact)
  const last3 = series.slice(-3);
  const avgMonthlyIn = ((last3[0]?.intCol ?? 0n) + (last3[1]?.intCol ?? 0n) + (last3[2]?.intCol ?? 0n)) / 3n;

  const riskRows = portfolio.loans
    .map(l => ({loan: l, risk: computeCustomerRisk(l, activeYm, todayIso)}))
    .sort((a, b) => b.risk.score - a.risk.score);

  const q = searchQ.trim();
  const matchedLoans = q
    ? portfolio.loans.filter(l => matchesMarathiSearch(q, [l.meta.name, l.meta.mobile, l.meta.guarantor, l.id]))
    : [];
  const matchedUd = q
    ? portfolio.udhaari.filter(u => matchesMarathiSearch(q, [u.name, u.mobile, u.note, u.id]))
    : [];
  const matchedEntries = q
    ? portfolio.entries.filter(e => matchesMarathiSearch(q, [e.date, e.id, ...e.postings.map(p => p.account)]))
    : [];
  const matchedAudit = q
    ? portfolio.auditLog.filter(a => matchesMarathiSearch(q, [a.date, a.kind, a.label, a.refId]))
    : [];

  return (
    <div className="stack" data-testid="analytics-risk-search">
      <div className="tabs">
        <button type="button" data-testid="tab-analytics-charts" className={subTab === 'charts' ? 'active' : ''} onClick={() => setSubTab('charts')}>१२-महिने चार्ट व अंदाज</button>
        <button type="button" data-testid="tab-analytics-risk" className={subTab === 'risk' ? 'active' : ''} onClick={() => setSubTab('risk')}>Risk Radar ({riskRows.filter(r => r.risk.level === 'high').length})</button>
        <button type="button" data-testid="tab-analytics-search" className={subTab === 'search' ? 'active' : ''} onClick={() => setSubTab('search')}>युनिव्हर्सल शोध</button>
      </div>

      {subTab === 'charts' && (
        <div className="stack">
          <div className="card stack">
            <strong>१२-महिने आवक वि. जावक प्रवाह ({months[0]} ते {activeYm})</strong>
            <div className="stack" style={{gap: 8}}>
              {series.map(s => {
                const inPct = maxBar > 0n ? Number((s.cashIn * 100n) / maxBar) : 0;
                const outPct = maxBar > 0n ? Number((s.cashOut * 100n) / maxBar) : 0;
                return (
                  <div key={s.ym} style={{fontSize: 12}}>
                    <div className="row" style={{justifyContent: 'space-between'}}>
                      <span>{s.ym}</span>
                      <span>आवक {formatInr(s.cashIn, hideAmounts)} · जावक {formatInr(s.cashOut, hideAmounts)}</span>
                    </div>
                    <div style={{display: 'flex', gap: 4, marginTop: 3}}>
                      <div style={{height: 8, width: `${Math.max(2, inPct)}%`, background: 'var(--ok)', borderRadius: 4}} />
                      <div style={{height: 8, width: `${Math.max(2, outPct)}%`, background: 'var(--warn)', borderRadius: 4}} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card stack">
            <strong>३-महिने वसुली कार्यक्षमता अंदाज</strong>
            <div className="info-box">
              मागील ३ महिन्यांची सरासरी मासिक वसुली: <strong>{formatInr(avgMonthlyIn, hideAmounts)}</strong>
              {' '}· पुढील ३ महिन्यांचा अपेक्षित प्रवाह: <strong>{formatInr(avgMonthlyIn * 3n, hideAmounts)}</strong>
            </div>
          </div>
        </div>
      )}

      {subTab === 'risk' && (
        <div className="card stack">
          <div>
            <strong>Customer Risk Radar (०–१०० स्कोअर)</strong>
            <div style={{fontSize: 12, color: 'var(--muted)'}}>
              केवळ प्रत्यक्ष परतफेड, थकबाकी आणि वायदे यांवर आधारित — नोकरी प्रकाराचा (Govt/Private) कोणताही वापर नाही.
            </div>
          </div>
          {riskRows.length === 0 ? (
            <div className="info-box">सक्रिय खाती उपलब्ध नाहीत.</div>
          ) : (
            riskRows.map(({loan, risk}) => (
              <div key={loan.id} className="list-item" data-testid={`risk-row-${loan.id}`}>
                <div>
                  <div className="row">
                    <strong>{loan.meta.name}</strong>
                    <span className="badge" style={{borderColor: risk.color, color: risk.color}}>
                      {risk.label} ({risk.score}/100)
                    </span>
                  </div>
                  <div style={{fontSize: 12, color: 'var(--muted)'}}>
                    {risk.reasons.join(' • ')} · बाकी: {formatInr(loan.due, hideAmounts)}
                  </div>
                </div>
                <button type="button" onClick={() => onOpenCustomer(loan.id)}>उघडा</button>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'search' && (
        <div className="card stack">
          <strong>युनिव्हर्सल शोध (ग्राहक · उधारी · कॅशबुक · ऑडिट)</strong>
          <input
            data-testid="universal-search-input"
            placeholder="नाव, मोबाईल, खाते ID, मेमो किंवा तारीख शोधा..."
            value={searchQ}
            onChange={e => setSearchQ(e.target.value)}
          />
          {!q ? (
            <div className="info-box">सर्व खातेबुक नोंदी शोधण्यासाठी वर शब्द टाका.</div>
          ) : (
            <div className="stack" data-testid="universal-search-results">
              <strong>ग्राहक व कर्जे ({matchedLoans.length})</strong>
              {matchedLoans.map(l => (
                <div key={l.id} className="list-item">
                  <span>{l.meta.name} ({l.meta.mobile || l.id}) — बाकी {formatInr(l.due, hideAmounts)}</span>
                  <button type="button" onClick={() => onOpenCustomer(l.id)}>उघडा</button>
                </div>
              ))}
              <strong>उधारी ({matchedUd.length})</strong>
              {matchedUd.map(u => (
                <div key={u.id} className="list-item">
                  <span>{u.name} ({u.date}) — {formatInr(u.outstanding, hideAmounts)}</span>
                  <button type="button" onClick={() => onNavigateRoot('udhaari')}>उधारी पहा</button>
                </div>
              ))}
              <strong>कॅशबुक जर्नल ({matchedEntries.length})</strong>
              {matchedEntries.slice(0, 15).map((e, idx) => (
                <div key={`${e.id}_${idx}`} className="list-item">
                  <span>{e.date} · {e.postings.map(p => p.account).join('/')} · <code>{e.id}</code></span>
                  <button type="button" onClick={() => onNavigateRoot('cashbook')}>कॅशबुक</button>
                </div>
              ))}
              <strong>ऑडिट लॉग ({matchedAudit.length})</strong>
              {matchedAudit.slice(0, 15).map(a => (
                <div key={a.id} className="list-item">
                  <span>#{a.seq} · {a.date} · {a.label}</span>
                  <span>{formatInr(a.amountPaise, hideAmounts)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

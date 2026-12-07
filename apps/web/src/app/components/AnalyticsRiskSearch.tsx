import {useState} from 'react';
import {type PortfolioView} from '../engine.js';
import {formatInr, matchesMarathiSearch, shiftYm, todayIst} from '../money.js';
import {computeCustomerRisk} from '../riskMath';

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

          <div className="grid">
            <div className="card stack" data-testid="top-debtors-card">
              <strong>टॉप-५ सर्वाधिक थकबाकीदार</strong>
              {[...portfolio.loans]
                .filter(l => !l.meta.closed && l.due > 0n)
                .sort((a, b) => (b.due > a.due ? 1 : -1))
                .slice(0, 5)
                .map(l => (
                  <div key={l.id} className="list-item">
                    <span>{l.meta.name} — <strong>{formatInr(l.due, hideAmounts)}</strong></span>
                    <button type="button" onClick={() => onOpenCustomer(l.id)}>उघडा</button>
                  </div>
                ))}
            </div>
            <div className="card stack" data-testid="top-principals-card">
              <strong>टॉप-५ सर्वाधिक मुद्दल खाती</strong>
              {[...portfolio.loans]
                .filter(l => !l.meta.closed && l.actualPrincipal > 0n)
                .sort((a, b) => (b.actualPrincipal > a.actualPrincipal ? 1 : -1))
                .slice(0, 5)
                .map(l => (
                  <div key={l.id} className="list-item">
                    <span>{l.meta.name} — <strong>{formatInr(l.actualPrincipal, hideAmounts)}</strong></span>
                    <button type="button" onClick={() => onOpenCustomer(l.id)}>उघडा</button>
                  </div>
                ))}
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

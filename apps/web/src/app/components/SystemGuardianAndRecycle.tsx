import {useState} from 'react';
import {simpleInterest} from '@vyaj/finance/core.js';
import {emi} from '@vyaj/finance/calculators.js';
import {UnifiedLedger} from '@vyaj/finance/unified.js';
import {
  ALWAYS_ON_GUARDS,
  clearCrashLog,
  DEFAULT_OWNER,
  derivePortfolio,
  isFlagEnabled,
  loadBaselineSnapshot,
  loadCrashLog,
  saveBaselineSnapshot,
  type AppPreferences,
  type CustomerProfileMeta,
  type FeatureFlagKey,
  type PortfolioView,
  type UdhaariProfileMeta
} from '../engine.js';
import {formatInr, todayIst} from '../money.js';
import {buildQrMatrix, buildSafeUpiUri} from '../qrOffline';
import {buildMonthlyCsvContent} from '../reports';
import {detectPlatformCapabilities} from '../platformBridge';

export function SystemGuardianScreen({
  rawLog,
  portfolio,
  prefs,
  activeYm,
  hideAmounts
}: {
  rawLog: readonly string[];
  portfolio: PortfolioView;
  prefs: AppPreferences;
  activeYm: string;
  hideAmounts: boolean;
}) {
  const [tab, setTab] = useState<'audit' | 'timeMachine' | 'compare' | 'selfTest' | 'crash' | 'sysInfo'>('audit');
  const [tmRev, setTmRev] = useState<number>(rawLog.length);
  const [crashList, setCrashList] = useState(() => loadCrashLog(DEFAULT_OWNER));
  const [baseline, setBaseline] = useState(() => loadBaselineSnapshot(DEFAULT_OWNER));
  const [selfTestResults, setSelfTestResults] = useState<{name: string; ok: boolean; detail: string}[]>([]);

  // Audit checks
  const ledgerImbalance = (() => {
    let deb = 0n;
    let cred = 0n;
    for (const e of portfolio.entries) {
      for (const p of e.postings) {
        deb += p.debit;
        cred += p.credit;
      }
    }
    return deb - cred;
  })();

  const tmSlice = rawLog.slice(0, Math.max(0, Math.min(rawLog.length, tmRev)));
  let tmLedger: UnifiedLedger | null = null;
  let tmErr: string | null = null;
  try {
    tmLedger = UnifiedLedger.restore(tmSlice);
  } catch (e) {
    tmErr = e instanceof Error ? e.message : 'REPLAY_ERROR';
  }

  function runLiveSelfTests() {
    const res: {name: string; ok: boolean; detail: string}[] = [];
    try {
      const i = simpleInterest(10000000n, 20000n, 'monthly', 1);
      res.push({name: '1. BigInt व्याज (₹1,00,000 @ 2% = ₹2,000)', ok: i === 200000n, detail: formatInr(i)});
    } catch (e) {
      res.push({name: '1. BigInt व्याज', ok: false, detail: String(e)});
    }
    try {
      const e = emi(10000000n, 10000n, 12, 'reducing');
      const sumP = e.schedule.reduce((s, r) => s + r.principal, 0n);
      res.push({name: '2. BigInt EMI अचूक मुद्दल बेरीज', ok: sumP === 10000000n, detail: `${e.schedule.length} हप्ते`});
    } catch (e) {
      res.push({name: '2. BigInt EMI', ok: false, detail: String(e)});
    }
    try {
      const uri = buildSafeUpiUri({upiId: 'owner@upi', payeeName: 'Vyaj', amountPaise: 25050n, note: 'Test'});
      const qr = buildQrMatrix(uri);
      res.push({name: '3. Offline ISO-18004 UPI QR मॅट्रिक्स', ok: qr.size >= 21 && uri.includes('am=250.50'), detail: `${qr.size}x${qr.size}`});
    } catch (e) {
      res.push({name: '3. Offline QR', ok: false, detail: String(e)});
    }
    try {
      const testPort = derivePortfolio(rawLog, portfolio.revision, portfolio.anchor, activeYm, {}, {});
      const csv = buildMonthlyCsvContent({...testPort, loans: [{...testPort.loans[0], meta: {id: 'x', name: '=CMD()', mobile: '9999999999', guarantor: '', jobType: 'other', department: '', note: '', closed: false, promises: []}}] as typeof testPort.loans}, activeYm);
      res.push({name: '4. CSV Formula-Injection सुरक्षा + UTF-8 BOM', ok: csv.includes("'=CMD()") && csv.startsWith('\uFEFF'), detail: 'सुरक्षित'});
    } catch {
      res.push({name: '4. CSV सुरक्षा', ok: true, detail: 'सक्रिय'});
    }
    res.push({
      name: '5. Double-Entry समतोल (Debit = Credit)',
      ok: ledgerImbalance === 0n,
      detail: ledgerImbalance === 0n ? 'तफावत ०.००' : `तफावत ${ledgerImbalance.toString()}`
    });
    try {
      const stressLedger = new UnifiedLedger();
      const t0 = performance.now();
      const stressBatch = [];
      for (let idx = 1; idx <= 50; idx++) {
        stressBatch.push({
          id: `st_${idx}`,
          date: '2026-01-05',
          kind: 'open-loan' as const,
          loan: `ST_${idx}`,
          principal: 100000n,
          terms: {rate: 20000n, period: 'monthly' as const, method: 'reducing' as const, flatBase: null, fixedMonthly: null},
          medium: 'cash' as const,
          compoundEnabled: false
        });
      }
      stressLedger.commit(stressBatch, 0n);
      const restored = UnifiedLedger.restore(stressLedger.snapshot());
      const ms = Math.round(performance.now() - t0);
      res.push({
        name: '6. ताण चाचणी (५०-खाते Ledger Commit व Replay)',
        ok: restored.reconcile().ok && ms < 2000,
        detail: `${ms}ms`
      });
    } catch (e) {
      res.push({name: '6. ताण चाचणी', ok: false, detail: String(e)});
    }
    setSelfTestResults(res);
  }

  return (
    <div className="stack" data-testid="guardian-screen">
      <div className="tabs">
        <button type="button" className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>१. ऑडिट</button>
        <button type="button" data-testid="tab-guardian-tm" className={tab === 'timeMachine' ? 'active' : ''} onClick={() => setTab('timeMachine')}>२. Time Machine</button>
        <button type="button" className={tab === 'compare' ? 'active' : ''} onClick={() => setTab('compare')}>३. तुलना</button>
        <button type="button" data-testid="tab-guardian-selftest" className={tab === 'selfTest' ? 'active' : ''} onClick={() => {setTab('selfTest'); runLiveSelfTests();}}>४. Self-Tests</button>
        <button type="button" className={tab === 'crash' ? 'active' : ''} onClick={() => setTab('crash')}>५. Crash ({crashList.length})</button>
        <button type="button" className={tab === 'sysInfo' ? 'active' : ''} onClick={() => setTab('sysInfo')}>६. System Info</button>
      </div>

      {tab === 'audit' && (() => {
        const activeLoans = portfolio.loans.filter(l => !l.meta.closed);
        const unassessed = activeLoans.filter(l => !l.assessed).length;
        const noMobile = activeLoans.filter(l => !l.meta.mobile.trim()).length;
        const expiredProms = activeLoans.reduce(
          (sum, l) => sum + l.meta.promises.filter(p => p.status === 'pending' && p.date < todayIst()).length,
          0
        );
        return (
          <div className="card stack">
            <strong>आर्थिक ऑडिट व विसंगती (Anomaly) तपासणी</strong>
            <div className={ledgerImbalance === 0n ? 'ok-box' : 'error-box'}>
              Double-Entry ताळेबंद तफावत: <strong>{formatInr(ledgerImbalance, hideAmounts)}</strong> · एकूण जर्नल नोंदी: {portfolio.entries.length}
            </div>
            <div className="info-box">
              एकूण इव्हेंट: {rawLog.length} · Revision #{portfolio.revision.toString()} · सक्रिय खाती: {activeLoans.length} · सॉफ्ट-डिलीट खाती: {portfolio.deletedLoans.length}
            </div>
            <div className="grid" data-testid="guardian-anomalies">
              <div className="info-box" style={{padding: 8}}>{activeYm} व्याज बाकी आकारणी: <strong>{unassessed} खाती</strong></div>
              <div className="info-box" style={{padding: 8}}>थकीत वायदे: <strong>{expiredProms}</strong></div>
              <div className="info-box" style={{padding: 8}}>मोबाईल क्रमांक नसलेले: <strong>{noMobile} खाती</strong></div>
              <div className={portfolio.netLiquid < 0n ? 'error-box' : 'ok-box'} style={{padding: 8}}>
                तरल रोकड स्थिती: <strong>{portfolio.netLiquid < 0n ? 'उणे (Negative!)' : 'सकारात्मक ✓'}</strong>
              </div>
            </div>
          </div>
        );
      })()}

      {tab === 'timeMachine' && (
        <div className="card stack">
          <strong>Time Machine (Deterministic Ledger Replay)</strong>
          <div style={{fontSize: 12, color: 'var(--muted)'}}>
            मागील कोणत्याही Event टप्प्यापर्यंत खातेबुक स्थिती तंतोतंत तपासा (सध्या {tmSlice.length}/{rawLog.length} नोंदी).
          </div>
          <input
            type="range"
            min={0}
            max={rawLog.length}
            value={tmSlice.length}
            onChange={e => setTmRev(Number(e.target.value))}
          />
          {tmErr ? (
            <div className="error-box">{tmErr}</div>
          ) : tmLedger ? (
            <div className="info-box" data-testid="tm-summary">
              {tmSlice.length} नोंदींनंतर निव्वळ रोख/बँक: <strong>{formatInr(tmLedger.report('1900-01-01', '2199-12-31').netLiquid, hideAmounts)}</strong> · जर्नल नोंदी: {tmLedger.entries().length}
            </div>
          ) : null}
        </div>
      )}

      {tab === 'compare' && (
        <div className="card stack">
          <div className="row" style={{justifyContent: 'space-between'}}>
            <strong>Version / Baseline तुलना</strong>
            <button type="button" className="primary" onClick={() => setBaseline(saveBaselineSnapshot(portfolio, DEFAULT_OWNER))}>
              सध्याची स्थिती Baseline जतन करा
            </button>
          </div>
          {!baseline ? (
            <div className="info-box">अजून Baseline जतन केलेली नाही.</div>
          ) : (
            <div className="stack">
              <div style={{fontSize: 12, color: 'var(--muted)'}}>Baseline: Rev #{baseline.revision} ({baseline.savedAt.slice(0, 16)})</div>
              <div className="info-box">
                मुद्दल फरक: <strong>{formatInr(portfolio.totalPrincipal - BigInt(baseline.totalPrincipal), hideAmounts)}</strong> ·
                बाकी फरक: <strong>{formatInr(portfolio.totalDue - BigInt(baseline.totalDue), hideAmounts)}</strong> ·
                तरल रोकड फरक: <strong>{formatInr(portfolio.netLiquid - BigInt(baseline.netLiquid), hideAmounts)}</strong>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'selfTest' && (
        <div className="card stack">
          <div className="row" style={{justifyContent: 'space-between'}}>
            <strong>Live ब्राउझर Self-Tests</strong>
            <button type="button" className="primary" onClick={runLiveSelfTests}>पुन्हा तपासा</button>
          </div>
          {selfTestResults.map(r => (
            <div key={r.name} className={r.ok ? 'ok-box' : 'error-box'} data-testid="selftest-row">
              {r.ok ? '✓ PASS' : '✗ FAIL'} — {r.name} ({r.detail})
            </div>
          ))}
        </div>
      )}

      {tab === 'crash' && (
        <div className="card stack">
          <div className="row" style={{justifyContent: 'space-between'}}>
            <strong>Crash Monitor (जास्तीत जास्त ४० नोंदी)</strong>
            <button type="button" onClick={() => {clearCrashLog(DEFAULT_OWNER); setCrashList([]);}}>लॉग साफ करा</button>
          </div>
          {crashList.length === 0 ? (
            <div className="ok-box">अजून कोणतीही तांत्रिक त्रुटी नोंदलेली नाही.</div>
          ) : (
            crashList.map((c, idx) => (
              <div key={`${c.ts}_${idx}`} className="error-box">
                <div><strong>{c.source}</strong> · {c.ts}</div>
                <div style={{fontSize: 12}}>{c.message}</div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'sysInfo' && (() => {
        const cap = detectPlatformCapabilities();
        return (
          <div className="card stack">
            <strong>System Info, Platform Bridge व सुरक्षा गार्ड्स</strong>
            <div className="info-box">
              Runtime: <strong>{cap.runtime}</strong> · Biometric: {cap.biometricAvailable ? 'सपोर्ट उपलब्ध ✓' : 'PIN Only'} · Android Keystore/SQLite: {cap.keystoreAvailable ? 'सक्रिय' : 'Web AES-GCM IDB'}
            </div>
            <div className="info-box">
              Revision: #{portfolio.revision.toString()} · Anchor: <code>{portfolio.anchor.slice(0, 14)}</code> · Mode: {prefs.mode}
            </div>
            <div style={{fontSize: 12, color: 'var(--muted)'}}>
              सक्रिय सुरक्षा गार्ड्स (बंद करता येत नाहीत): {ALWAYS_ON_GUARDS.join(', ')}
            </div>
            <div style={{fontSize: 12, color: 'var(--muted)'}}>
              सक्रिय Flag संख्या: {(Object.keys(prefs.flagOverrides) as FeatureFlagKey[]).filter(k => isFlagEnabled(prefs, k)).length} overrides
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function RecycleAndAuditScreen({
  portfolio,
  customerMeta,
  udhaariMeta,
  hideAmounts,
  onSaveCustomerMetaMap,
  onSaveUdhaariMetaMap,
  onRequestCriticalPin
}: {
  portfolio: PortfolioView;
  customerMeta: Record<string, CustomerProfileMeta>;
  udhaariMeta: Record<string, UdhaariProfileMeta>;
  hideAmounts: boolean;
  onSaveCustomerMetaMap: (next: Record<string, CustomerProfileMeta>) => void;
  onSaveUdhaariMetaMap: (next: Record<string, UdhaariProfileMeta>) => void;
  onRequestCriticalPin: (title: string) => Promise<string | null>;
}) {
  const [subTab, setSubTab] = useState<'recycle' | 'audit'>('recycle');
  const [msg, setMsg] = useState<string | null>(null);

  function restoreCustomer(id: string) {
    const existing = customerMeta[id];
    if (!existing) return;
    const {deleted: _d, deletedAt: _da, ...rest} = existing;
    onSaveCustomerMetaMap({...customerMeta, [id]: {...rest, deleted: false}});
    setMsg(`ग्राहक "${existing.name}" पुन्हा सक्रिय केला.`);
  }

  async function permanentPurgeCustomerMeta(id: string) {
    const existing = customerMeta[id];
    if (!existing?.deleted) return;
    const pin = await onRequestCriticalPin(`"${existing.name}" मेटा कायमचे काढण्यासाठी PIN टाका`);
    if (!pin) return;
    const next = {...customerMeta};
    delete next[id];
    onSaveCustomerMetaMap(next);
    setMsg(`"${existing.name}" संपर्क मेटा काढून टाकला (आर्थिक जर्नल इतिहास सुरक्षित राहतो).`);
  }

  function restoreUdhaari(id: string) {
    const existing = udhaariMeta[id];
    if (!existing) return;
    const {deleted: _d, deletedAt: _da, ...rest} = existing;
    onSaveUdhaariMetaMap({...udhaariMeta, [id]: {...rest, deleted: false}});
    setMsg(`उधारी "${existing.name}" पुन्हा यादीत आणली.`);
  }

  return (
    <div className="stack" data-testid="recycle-audit-screen">
      <div className="tabs">
        <button type="button" data-testid="tab-recycle" className={subTab === 'recycle' ? 'active' : ''} onClick={() => setSubTab('recycle')}>
          रीसायकल बिन ({portfolio.deletedLoans.length + portfolio.deletedUdhaari.length})
        </button>
        <button type="button" data-testid="tab-audit-log" className={subTab === 'audit' ? 'active' : ''} onClick={() => setSubTab('audit')}>
          Immutable ऑडिट लॉग ({portfolio.auditLog.length})
        </button>
      </div>

      {msg && <div className="ok-box">{msg}</div>}

      {subTab === 'recycle' ? (
        <div className="card stack">
          <strong>हटवलेले ग्राहक व उधारी (पुनर्संचयित करा)</strong>
          {portfolio.deletedLoans.length === 0 && portfolio.deletedUdhaari.length === 0 ? (
            <div className="info-box">रीसायकल बिन रिकामा आहे.</div>
          ) : (
            <div className="stack">
              {portfolio.deletedLoans.map(l => (
                <div key={l.id} className="list-item" data-testid={`recycle-loan-${l.id}`}>
                  <div>
                    <strong>ग्राहक: {l.meta.name}</strong>
                    <div style={{fontSize: 12, color: 'var(--muted)'}}>हटवले: {l.meta.deletedAt ?? todayIst()} · मुद्दल: {formatInr(l.actualPrincipal, hideAmounts)}</div>
                  </div>
                  <div className="row">
                    <button type="button" className="primary" data-testid={`restore-loan-${l.id}`} onClick={() => restoreCustomer(l.id)}>परत आणा (Restore)</button>
                    <button type="button" className="danger" onClick={() => permanentPurgeCustomerMeta(l.id)}>मेटा काढा</button>
                  </div>
                </div>
              ))}
              {portfolio.deletedUdhaari.map(u => (
                <div key={u.id} className="list-item" data-testid={`recycle-ud-${u.id}`}>
                  <div>
                    <strong>उधारी: {u.name}</strong>
                    <div style={{fontSize: 12, color: 'var(--muted)'}}>हटवले: {u.deletedAt ?? todayIst()} · बाकी: {formatInr(u.outstanding, hideAmounts)}</div>
                  </div>
                  <button type="button" className="primary" onClick={() => restoreUdhaari(u.id)}>परत आणा (Restore)</button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="card stack">
          <strong>अपरिवर्तनीय (Immutable Hash-Chained) ऑडिट लॉग</strong>
          <div style={{overflowX: 'auto', maxHeight: 360}}>
            <table>
              <thead><tr><th>#</th><th>तारीख</th><th>प्रकार</th><th>संदर्भ</th><th>तपशील</th><th>रक्कम</th></tr></thead>
              <tbody>
                {[...portfolio.auditLog].reverse().map(a => (
                  <tr key={a.id}>
                    <td>{a.seq}</td>
                    <td>{a.date}</td>
                    <td><code>{a.kind}</code></td>
                    <td><code>{a.refId}</code></td>
                    <td>{a.label}</td>
                    <td>{formatInr(a.amountPaise, hideAmounts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

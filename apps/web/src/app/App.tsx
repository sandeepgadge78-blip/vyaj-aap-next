import {useCallback, useEffect, useRef, useState} from 'react';
import {
  afterVerifiedUnlock,
  bars,
  initialState,
  mustLock,
  transition,
  type Action,
  type Layout,
  type Root,
  type State
} from '../navigation/core.js';
import type {FinancialEvent} from '@vyaj/finance/unified.js';
import {
  configurePin,
  createGate,
  DEFAULT_OWNER,
  derivePortfolio,
  hasConfiguredPin,
  isFlagEnabled,
  loadCustomerMetaMap,
  loadPreferences,
  loadUdhaariMetaMap,
  openUnlockedRuntime,
  saveCustomerMetaMap,
  savePreferences,
  saveUdhaariMetaMap,
  type AppPreferences,
  type CustomerProfileMeta,
  type OperatingMode,
  type PortfolioView,
  type UnlockedRuntime
} from './engine.js';
import {currentYmIst, formatInr} from './money.js';
import {LockScreen} from './components/LockScreen';
import {CustomerDetailScreen, CustomersListScreen} from './components/CustomerWorkspace';
import {CashbookScreen, QuickCollectionScreen, UdhaariScreen} from './components/UdhaariCashbook';
import {BackupSettingsScreen, ToolsScreen} from './components/ToolsBackupSettings';
import {buildMasterMonthlyA4Html, exportMonthlyCsv, printHtmlA4} from './reports';

const NAV_MARKER = 'vyaj-infinity-x-nav-v1';

const ROOT_LABELS: Record<Root, string> = {
  home: 'Home',
  months: 'Months',
  customers: 'ग्राहक',
  collection: 'वसुली',
  reports: 'Reports',
  more: 'More',
  day: 'दिवस',
  udhaari: 'उधारी',
  cashbook: 'कॅशबुक',
  new: 'नवीन'
};

export function App() {
  const [nav, setNav] = useState<State>(() => initialState());
  const navRef = useRef(nav);
  navRef.current = nav;

  const [hasPin, setHasPin] = useState(() => hasConfiguredPin(DEFAULT_OWNER));
  const [prefs, setPrefs] = useState<AppPreferences>(() => loadPreferences(DEFAULT_OWNER));
  const [activeYm, setActiveYm] = useState(() => currentYmIst());
  const [customerMeta, setCustomerMeta] = useState<Record<string, CustomerProfileMeta>>(() => loadCustomerMetaMap(DEFAULT_OWNER));
  const [udhaariMeta, setUdhaariMeta] = useState<Record<string, {name: string; mobile: string}>>(() => loadUdhaariMetaMap(DEFAULT_OWNER));

  const [runtime, setRuntime] = useState<UnlockedRuntime | null>(null);
  const runtimeRef = useRef<UnlockedRuntime | null>(null);
  runtimeRef.current = runtime;

  const [portfolio, setPortfolio] = useState<PortfolioView | null>(null);
  const [rawLog, setRawLog] = useState<readonly string[]>([]);
  const [rawRev, setRawRev] = useState<bigint>(0n);
  const [rawAnchor, setRawAnchor] = useState<string>('');
  const [recoveryPending, setRecoveryPending] = useState<{status: string; anchor: string} | null>(null);

  const [lockBusy, setLockBusy] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);
  const [retryAfterMs, setRetryAfterMs] = useState(0);
  const [showNewLoanForm, setShowNewLoanForm] = useState(false);

  const [pinModal, setPinModal] = useState<{title: string; resolve: (pin: string | null) => void} | null>(null);
  const [pinModalInput, setPinModalInput] = useState('');

  const activityRef = useRef(Date.now());
  const gateRef = useRef<Awaited<ReturnType<typeof createGate>> | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    savePreferences(prefs, DEFAULT_OWNER);
  }, [prefs]);

  const lockNow = useCallback(() => {
    runtimeRef.current?.gate.lock();
    runtimeRef.current?.close();
    setRuntime(null);
    setPortfolio(null);
    setRawLog([]);
    setRecoveryPending(null);
    setNav(s => transition(s, {type: 'lock'}).state);
  }, []);

  const syncGuard = useCallback((state: State) => {
    const cur = history.state as {marker?: string; kind?: string} | null;
    if (!cur || cur.marker !== NAV_MARKER) history.replaceState({marker: NAV_MARKER, kind: 'base'}, '');
    if (!state.locked && (state.overlay !== null || state.screen.kind !== 'root' || state.screen.id !== 'home')) {
      const latest = history.state as {marker?: string; kind?: string} | null;
      if (latest?.kind !== 'guard') history.pushState({marker: NAV_MARKER, kind: 'guard'}, '');
    }
  }, []);

  const dispatchNav = useCallback((action: Action) => {
    if (action.type === 'lock') {
      lockNow();
      return;
    }
    if (!navRef.current.locked && mustLock(activityRef.current, Date.now(), !document.hidden)) {
      lockNow();
      return;
    }
    activityRef.current = Date.now();
    if (runtimeRef.current) {
      try {
        runtimeRef.current.gate.activity(runtimeRef.current.session);
      } catch {
        lockNow();
        return;
      }
    }
    setNav(prev => {
      const res = transition(prev, action);
      if (action.type !== 'back') syncGuard(res.state);
      return res.state;
    });
    if (action.type === 'root' && action.id === 'new') setShowNewLoanForm(true);
    else if (action.type === 'root' && action.id !== 'customers') setShowNewLoanForm(false);
  }, [lockNow, syncGuard]);

  // Browser back / visibility / pagehide / 60s inactivity lock adapter
  useEffect(() => {
    const cur = history.state as {marker?: string; kind?: string} | null;
    if (!cur || cur.marker !== NAV_MARKER) history.replaceState({marker: NAV_MARKER, kind: 'base'}, '');

    const onPop = (event: PopStateEvent) => {
      const st = event.state as {marker?: string; kind?: string} | null;
      if (mustLock(activityRef.current, Date.now(), !document.hidden)) {
        lockNow();
        return;
      }
      if (!st || st.marker !== NAV_MARKER) {
        lockNow();
        return;
      }
      if (st.kind === 'guard') return;
      setNav(prev => {
        const res = transition(prev, {type: 'back'});
        syncGuard(res.state);
        return res.state;
      });
    };

    const checkLock = () => {
      if (!navRef.current.locked && mustLock(activityRef.current, Date.now(), !document.hidden)) lockNow();
    };
    const onActivity = () => {
      checkLock();
      if (!navRef.current.locked) activityRef.current = Date.now();
    };

    window.addEventListener('popstate', onPop);
    document.addEventListener('visibilitychange', checkLock);
    window.addEventListener('pagehide', lockNow);
    document.addEventListener('pointerdown', onActivity);
    document.addEventListener('keydown', onActivity);
    const id = window.setInterval(checkLock, 500);
    return () => {
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('visibilitychange', checkLock);
      window.removeEventListener('pagehide', lockNow);
      document.removeEventListener('pointerdown', onActivity);
      document.removeEventListener('keydown', onActivity);
      window.clearInterval(id);
    };
  }, [lockNow, syncGuard]);

  const loadLedger = useCallback(async (rt: UnlockedRuntime) => {
    try {
      const rec = await rt.handle.service.inspectRecovery();
      if (rec.status !== 'confirmed' && rec.pending) {
        setRecoveryPending({status: rec.status, anchor: rec.pending.anchor});
        return;
      }
      setRecoveryPending(null);
      const state = await rt.handle.service.read(rec.head.anchor);
      setRawLog(state.log);
      setRawRev(state.revision);
      setRawAnchor(state.anchor);
    } catch (e) {
      if (e instanceof Error && e.message.includes('SESSION_DENIED')) lockNow();
      else throw e;
    }
  }, [lockNow]);

  useEffect(() => {
    if (!runtime || recoveryPending) {
      setPortfolio(null);
      return;
    }
    try {
      setPortfolio(derivePortfolio(rawLog, rawRev, rawAnchor, activeYm, customerMeta, udhaariMeta));
    } catch {
      setPortfolio(null);
    }
  }, [runtime, recoveryPending, rawLog, rawRev, rawAnchor, activeYm, customerMeta, udhaariMeta]);

  async function unlockWithPin(pin: string) {
    setLockBusy(true);
    setLockError(null);
    try {
      if (!gateRef.current) gateRef.current = await createGate(DEFAULT_OWNER);
      const rt = await openUnlockedRuntime(gateRef.current, pin, DEFAULT_OWNER);
      setRuntime(rt);
      await loadLedger(rt);
      activityRef.current = Date.now();
      setFailures(0);
      setRetryAfterMs(0);
      setNav(prev => {
        const next = afterVerifiedUnlock(prev);
        syncGuard(next);
        return next;
      });
    } catch (e) {
      if (gateRef.current) {
        const st = gateRef.current.status();
        setFailures(st.failures);
        setRetryAfterMs(st.retryAfterMs);
      }
      setLockError(e instanceof Error ? e.message : 'अनलॉक अयशस्वी');
    } finally {
      setLockBusy(false);
    }
  }

  async function handleSetupPin(pin: string) {
    setLockBusy(true);
    setLockError(null);
    try {
      await configurePin(pin, DEFAULT_OWNER);
      setHasPin(true);
      await unlockWithPin(pin);
    } catch (e) {
      setLockError(e instanceof Error ? e.message : 'PIN सेटअप अयशस्वी');
      setLockBusy(false);
    }
  }

  function requestCriticalPin(title: string): Promise<string | null> {
    return new Promise(resolve => {
      setPinModalInput('');
      setPinModal({title, resolve});
    });
  }

  async function handleResumeRecovery() {
    if (!runtime || !recoveryPending) return;
    const pin = await requestCriticalPin('प्रलंबित व्यवहार सुरक्षितपणे पूर्ण (Recover) करण्यासाठी PIN टाका');
    if (!pin) return;
    const permit = await runtime.authorizeCritical('restore', recoveryPending.anchor, pin);
    await runtime.handle.service.resumeRecovery(recoveryPending.anchor, permit);
    await loadLedger(runtime);
  }

  async function handleCommit(events: readonly FinancialEvent[]) {
    if (!runtime) throw new Error('LOCKED');
    await runtime.commitEvents(events, rawRev, rawAnchor);
    await loadLedger(runtime);
  }

  function updateCustomerMeta(meta: CustomerProfileMeta) {
    const next = {...customerMeta, [meta.id]: meta};
    setCustomerMeta(next);
    saveCustomerMetaMap(next, DEFAULT_OWNER);
  }

  function updateUdhaariMeta(id: string, name: string, mobile: string) {
    const next = {...udhaariMeta, [id]: {name, mobile}};
    setUdhaariMeta(next);
    saveUdhaariMetaMap(next, DEFAULT_OWNER);
  }

  if (nav.locked || !runtime) {
    return (
      <LockScreen
        hasPin={hasPin}
        failures={failures}
        retryAfterMs={retryAfterMs}
        busy={lockBusy}
        error={lockError}
        onSetupPin={handleSetupPin}
        onUnlock={unlockWithPin}
      />
    );
  }

  const bottomIds = bars[nav.layout];

  return (
    <div className="app-wrap" data-testid="app-shell">
      <header className="topbar">
        <div className="brand">
          <strong>{prefs.bizName}</strong>
          <small>VYAJ INFINITY X · BigInt Ledger Rev #{rawRev.toString()}</small>
        </div>
        <div className="row">
          <button
            type="button"
            data-testid="btn-privacy"
            onClick={() => setPrefs({...prefs, hideAmounts: !prefs.hideAmounts})}
          >
            {prefs.hideAmounts ? 'रक्कम दाखवा' : 'रक्कम लपवा'}
          </button>
          <button type="button" data-testid="btn-notifications" onClick={() => dispatchNav({type: 'overlay', id: 'notifications'})}>
            सूचना
          </button>
          <button type="button" data-testid="btn-menu" onClick={() => dispatchNav({type: 'overlay', id: 'menu'})}>
            मेनू
          </button>
        </div>
      </header>

      {recoveryPending && (
        <div className="card stack" style={{marginBottom: 14, borderColor: 'var(--warn)'}}>
          <strong>प्रलंबित व्यवहार सापडला ({recoveryPending.status})</strong>
          <p style={{margin: 0, color: 'var(--muted)'}}>मागील सत्रात अपूर्ण राहिलेला सुरक्षित व्यवहार पूर्ण करण्यासाठी खालील बटण दाबा.</p>
          <button type="button" className="primary" onClick={handleResumeRecovery}>व्यवहार सुरक्षित Recover करा</button>
        </div>
      )}

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'home' && (
        <div className="stack" data-testid="dashboard-screen">
          <div className="card row" style={{justifyContent: 'space-between'}}>
            <div className="row">
              {(['simple', 'pro', 'enterprise360'] as OperatingMode[]).map(m => (
                <button
                  key={m}
                  type="button"
                  className={prefs.mode === m ? 'active' : ''}
                  onClick={() => setPrefs({...prefs, mode: m, flagOverrides: {}})}
                >
                  {m === 'simple' ? 'Simple' : m === 'pro' ? 'Pro' : 'Ultra'}
                </button>
              ))}
            </div>
            <input
              aria-label="महिना"
              type="month"
              style={{maxWidth: 170}}
              value={activeYm}
              onChange={e => setActiveYm(e.target.value)}
            />
          </div>

          <div className="grid">
            <div className="card">
              <small>एकूण मुद्दल ({portfolio.loans.filter(l => !l.meta.closed).length} सक्रिय)</small>
              <div className="metric-val" data-testid="kpi-principal">{formatInr(portfolio.totalPrincipal, prefs.hideAmounts)}</div>
            </div>
            <div className="card">
              <small>निव्वळ रोख + बँक (Net Liquid)</small>
              <div className="metric-val" data-testid="kpi-liquid">{formatInr(portfolio.netLiquid, prefs.hideAmounts)}</div>
            </div>
            <div className="card">
              <small>बाकी व्याज (Due)</small>
              <div className="metric-val" data-testid="kpi-due">{formatInr(portfolio.totalDue, prefs.hideAmounts)}</div>
            </div>
            <div className="card">
              <small>एकूण व्याज उत्पन्न</small>
              <div className="metric-val">{formatInr(portfolio.interestIncome, prefs.hideAmounts)}</div>
            </div>
            <div className="card">
              <small>स्वतंत्र उधारी बाकी</small>
              <div className="metric-val">{formatInr(portfolio.totalUdhaariOutstanding, prefs.hideAmounts)}</div>
            </div>
          </div>

          <div className="card stack">
            <strong>मुख्य कृती (Quick Actions)</strong>
            <div className="row">
              <button type="button" className="primary" data-testid="dash-new-loan" onClick={() => dispatchNav({type: 'root', id: 'new'})}>+ नवीन कर्ज</button>
              <button type="button" data-testid="dash-customers" onClick={() => dispatchNav({type: 'root', id: 'customers'})}>ग्राहक यादी</button>
              <button type="button" onClick={() => dispatchNav({type: 'root', id: 'collection'})}>फास्ट वसुली</button>
              {isFlagEnabled(prefs, 'udhaari') && (
                <button type="button" onClick={() => dispatchNav({type: 'root', id: 'udhaari'})}>उधारी</button>
              )}
              {isFlagEnabled(prefs, 'cashbook') && (
                <button type="button" onClick={() => dispatchNav({type: 'root', id: 'cashbook'})}>कॅशबुक</button>
              )}
              <button type="button" onClick={() => dispatchNav({type: 'root', id: 'reports'})}>कॅल्क्युलेटर</button>
              <button type="button" data-testid="dash-master-pdf" onClick={() => printHtmlA4(buildMasterMonthlyA4Html(portfolio, prefs, activeYm))}>मास्टर PDF</button>
              <button type="button" data-testid="dash-export-csv" onClick={() => exportMonthlyCsv(portfolio, activeYm)}>Excel / CSV</button>
              <button type="button" onClick={() => dispatchNav({type: 'root', id: 'more'})}>बॅकअप व सेटिंग्ज</button>
            </div>
          </div>
        </div>
      )}

      {portfolio && nav.screen.kind === 'root' && (nav.screen.id === 'customers' || nav.screen.id === 'new') && (
        <CustomersListScreen
          loans={portfolio.loans}
          activeYm={activeYm}
          hideAmounts={prefs.hideAmounts}
          showNewForm={showNewLoanForm || nav.screen.id === 'new'}
          onOpenNew={() => setShowNewLoanForm(v => !v)}
          onOpenCustomer={id => dispatchNav({type: 'customer', id})}
          onCreateLoan={async (ev, meta) => {
            await handleCommit([ev]);
            updateCustomerMeta(meta);
            setShowNewLoanForm(false);
          }}
        />
      )}

      {portfolio && nav.screen.kind === 'customer' && (() => {
        const currentLoan = portfolio.loans.find(l => l.id === nav.screen.id);
        if (!currentLoan) {
          return (
            <div className="card stack">
              <strong>ग्राहक सापडला नाही.</strong>
              <button type="button" onClick={() => dispatchNav({type: 'root', id: 'customers'})}>ग्राहक यादीकडे जा</button>
            </div>
          );
        }
        return (
          <CustomerDetailScreen
            loan={currentLoan}
            prefs={prefs}
            activeYm={activeYm}
            tab={nav.screen.tab}
            hideAmounts={prefs.hideAmounts}
            onTabChange={tab => dispatchNav({type: 'tab', tab})}
            onCommit={handleCommit}
            onSaveMeta={updateCustomerMeta}
            onBack={() => dispatchNav({type: 'back'})}
          />
        );
      })()}

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'collection' && (
        <QuickCollectionScreen
          loans={portfolio.loans}
          hideAmounts={prefs.hideAmounts}
          onOpenCustomer={id => dispatchNav({type: 'customer', id})}
          onCommit={handleCommit}
        />
      )}

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'udhaari' && (
        <UdhaariScreen
          items={portfolio.udhaari}
          hideAmounts={prefs.hideAmounts}
          onCommit={handleCommit}
          onSaveUdhaariMeta={updateUdhaariMeta}
          onSaveConvertedLoanMeta={updateCustomerMeta}
          onOpenLoan={id => dispatchNav({type: 'customer', id})}
        />
      )}

      {portfolio && nav.screen.kind === 'root' && (nav.screen.id === 'cashbook' || nav.screen.id === 'months' || nav.screen.id === 'day') && (
        <CashbookScreen
          portfolio={portfolio}
          activeYm={activeYm}
          hideAmounts={prefs.hideAmounts}
          onCommit={handleCommit}
        />
      )}

      {nav.screen.kind === 'root' && nav.screen.id === 'reports' && (
        <ToolsScreen hideAmounts={prefs.hideAmounts} />
      )}

      {nav.screen.kind === 'root' && nav.screen.id === 'more' && (
        <BackupSettingsScreen
          runtime={runtime}
          prefs={prefs}
          onUpdatePrefs={setPrefs}
          onRequestCriticalPin={requestCriticalPin}
          onLockNow={lockNow}
          onReloadLedger={() => loadLedger(runtime)}
        />
      )}

      <nav className="bottom-nav" aria-label="मुख्य नेव्हिगेशन">
        {bottomIds.map(id => (
          <button
            key={id}
            type="button"
            data-testid={`bottom-${id}`}
            className={nav.screen.kind === 'root' && nav.screen.id === id ? 'active' : ''}
            onClick={() => dispatchNav({type: 'root', id})}
          >
            {ROOT_LABELS[id]}
          </button>
        ))}
      </nav>

      {nav.overlay !== null && (
        <div className="modal-backdrop" onClick={() => dispatchNav({type: 'close'})}>
          <div className="modal-card stack" data-testid={`overlay-${nav.overlay}`} onClick={e => e.stopPropagation()}>
            <div className="row" style={{justifyContent: 'space-between'}}>
              <strong>{nav.overlay === 'menu' ? 'VYAJ INFINITY X — मुख्य मेनू' : 'स्मार्ट सूचना'}</strong>
              <button type="button" onClick={() => dispatchNav({type: 'close'})}>बंद</button>
            </div>
            {nav.overlay === 'menu' ? (
              <div className="stack">
                <div className="row">
                  {(['home', 'customers', 'collection', 'udhaari', 'cashbook', 'reports', 'more'] as Root[]).map(r => (
                    <button key={r} type="button" onClick={() => dispatchNav({type: 'root', id: r})}>{ROOT_LABELS[r]}</button>
                  ))}
                </div>
                <strong style={{marginTop: 8}}>Bottom Bar मांडणी</strong>
                <div className="row">
                  {(['classic', 'advanced', 'business'] as Layout[]).map(l => (
                    <button
                      key={l}
                      type="button"
                      className={nav.layout === l ? 'active' : ''}
                      onClick={() => dispatchNav({type: 'layout', layout: l})}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <button type="button" className="danger" onClick={lockNow}>अ‍ॅप लॉक करा</button>
              </div>
            ) : (
              <div className="stack">
                <p style={{margin: 0, color: 'var(--muted)'}}>
                  {portfolio && portfolio.totalDue > 0n
                    ? `एकूण थकीत व्याज: ${formatInr(portfolio.totalDue, prefs.hideAmounts)}`
                    : 'सध्या कोणतीही तातडीची थकबाकी नाही.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {pinModal && (
        <div className="modal-backdrop">
          <form
            className="modal-card stack"
            data-testid="critical-pin-modal"
            onSubmit={e => {
              e.preventDefault();
              const p = pinModalInput;
              const res = pinModal.resolve;
              setPinModal(null);
              res(/^\d{6}$/.test(p) ? p : null);
            }}
          >
            <strong>सुरक्षा पडताळणी (Critical Permit)</strong>
            <p style={{margin: 0, color: 'var(--muted)'}}>{pinModal.title}</p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              data-testid="critical-pin-input"
              value={pinModalInput}
              onChange={e => setPinModalInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              autoFocus
            />
            <div className="row" style={{justifyContent: 'flex-end'}}>
              <button
                type="button"
                onClick={() => {
                  const res = pinModal.resolve;
                  setPinModal(null);
                  res(null);
                }}
              >
                रद्द करा
              </button>
              <button type="submit" className="primary" data-testid="critical-pin-submit">पडताळा</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

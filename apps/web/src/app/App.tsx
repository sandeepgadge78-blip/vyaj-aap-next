import {lazy, Suspense, useCallback, useEffect, useRef, useState} from 'react';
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
  DEFAULT_DASH_SECTIONS,
  DEFAULT_OWNER,
  derivePortfolio,
  getLastExportAgeDays,
  hasConfiguredPin,
  isFlagEnabled,
  loadCustomerMetaMap,
  loadDashboardLayout,
  loadPreferences,
  loadUdhaariMetaMap,
  openUnlockedRuntime,
  recordAppError,
  saveCustomerMetaMap,
  saveDashboardLayout,
  savePreferences,
  saveUdhaariMetaMap,
  type AppPreferences,
  type CustomerProfileMeta,
  type DashSectionConfig,
  type OperatingMode,
  type PortfolioView,
  type UdhaariProfileMeta,
  type UnlockedRuntime
} from './engine.js';
import {currentYmIst, formatInr, todayIst} from './money.js';
import {LockScreen} from './components/LockScreen';
import {CustomerDetailScreen, CustomersListScreen} from './components/CustomerWorkspace';
import {CashbookScreen, QuickCollectionScreen, UdhaariScreen} from './components/UdhaariCashbook';
import {BackupSettingsScreen, ToolsScreen} from './components/ToolsBackupSettings';
import {computeBusinessHealth} from './riskMath';
import {buildDetailedMasterA4Html, buildMasterMonthlyA4Html, exportMonthlyCsv, printHtmlA4} from './reports';

const AnalyticsRiskSearchScreen = lazy(() => import('./components/AnalyticsRiskSearch').then(m => ({default: m.AnalyticsRiskSearchScreen})));
const DaySummaryScreen = lazy(() => import('./components/DayAndMonthScreens').then(m => ({default: m.DaySummaryScreen})));
const MonthActivityScreen = lazy(() => import('./components/DayAndMonthScreens').then(m => ({default: m.MonthActivityScreen})));
const RecoveryQueueScreen = lazy(() => import('./components/SmartToolsAndRecovery').then(m => ({default: m.RecoveryQueueScreen})));
const SmartToolsScreen = lazy(() => import('./components/SmartToolsAndRecovery').then(m => ({default: m.SmartToolsScreen})));
const SystemGuardianScreen = lazy(() => import('./components/SystemGuardianAndRecycle').then(m => ({default: m.SystemGuardianScreen})));
const RecycleAndAuditScreen = lazy(() => import('./components/SystemGuardianAndRecycle').then(m => ({default: m.RecycleAndAuditScreen})));
const CalendarAndFyScreen = lazy(() => import('./components/BusinessEnhancements').then(m => ({default: m.CalendarAndFyScreen})));
const GuarantorExplorerScreen = lazy(() => import('./components/BusinessEnhancements').then(m => ({default: m.GuarantorExplorerScreen})));
const SimulationSandboxScreen = lazy(() => import('./components/BusinessEnhancements').then(m => ({default: m.SimulationSandboxScreen})));
const CloudSyncAndDrivePanel = lazy(() => import('./components/CloudSyncAndDrivePanel').then(m => ({default: m.CloudSyncAndDrivePanel})));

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
  const [udhaariMeta, setUdhaariMeta] = useState<Record<string, UdhaariProfileMeta>>(() => loadUdhaariMetaMap(DEFAULT_OWNER));
  const [dashLayout, setDashLayout] = useState<DashSectionConfig[]>(() => loadDashboardLayout(DEFAULT_OWNER));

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
  const [reportsSubTab, setReportsSubTab] = useState<'calc' | 'analytics' | 'recovery' | 'calendar' | 'guarantor' | 'sim'>('calc');
  const [moreSubTab, setMoreSubTab] = useState<'backup' | 'sync' | 'smart' | 'guardian' | 'recycle'>('backup');
  const [showCustomDashModal, setShowCustomDashModal] = useState(false);
  const [showPromiseDrawer, setShowPromiseDrawer] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<{prompt: () => Promise<{outcome: string}>} | null>(null);

  const [pinModal, setPinModal] = useState<{title: string; resolve: (pin: string | null) => void} | null>(null);
  const [pinModalInput, setPinModalInput] = useState('');

  const activityRef = useRef(Date.now());
  const gateRef = useRef<Awaited<ReturnType<typeof createGate>> | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    savePreferences(prefs, DEFAULT_OWNER);
  }, [prefs]);

  useEffect(() => {
    const onErr = (ev: ErrorEvent) => recordAppError('window.error', ev.error ?? ev.message, DEFAULT_OWNER);
    const onRej = (ev: PromiseRejectionEvent) => recordAppError('unhandledrejection', ev.reason, DEFAULT_OWNER);
    const onInstallPrompt = (ev: Event) => {
      ev.preventDefault();
      setInstallPrompt(ev as unknown as {prompt: () => Promise<{outcome: string}>});
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
    };
  }, []);

  const lockNow = useCallback(() => {
    runtimeRef.current?.gate.lock();
    runtimeRef.current?.close();
    setRuntime(null);
    setPortfolio(null);
    setRawLog([]);
    setRecoveryPending(null);
    setShowNewLoanForm(false);
    setShowCustomDashModal(false);
    setShowPromiseDrawer(false);
    setReportsSubTab('calc');
    setMoreSubTab('backup');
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

  function replaceCustomerMetaMap(next: Record<string, CustomerProfileMeta>) {
    setCustomerMeta(next);
    saveCustomerMetaMap(next, DEFAULT_OWNER);
  }

  function updateUdhaariMeta(id: string, patch: UdhaariProfileMeta) {
    const next = {...udhaariMeta, [id]: patch};
    setUdhaariMeta(next);
    saveUdhaariMetaMap(next, DEFAULT_OWNER);
  }

  function replaceUdhaariMetaMap(next: Record<string, UdhaariProfileMeta>) {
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
  const todayIso = todayIst();
  const exportAgeDays = getLastExportAgeDays(runtime.owner);
  const allPendingPromises = portfolio
    ? portfolio.loans.flatMap(l =>
        l.meta.promises
          .filter(p => p.status === 'pending')
          .map(p => ({loan: l, promise: p, overdue: p.date < todayIso, isToday: p.date === todayIso}))
      )
    : [];
  const urgentPromises = allPendingPromises.filter(x => x.overdue || x.isToday);
  const unassessedCount = portfolio ? portfolio.loans.filter(l => !l.meta.closed && !l.assessed).length : 0;
  const notifCount = urgentPromises.length + (portfolio && portfolio.totalDue > 0n ? 1 : 0) + (unassessedCount > 0 ? 1 : 0);

  return (
    <div className="app-wrap" data-testid="app-shell">
      <header className="topbar">
        <div className="brand">
          <strong>{prefs.bizName}</strong>
          <small>VYAJ INFINITY X · BigInt Ledger Rev #{rawRev.toString()}</small>
        </div>
        <div className="row">
          {installPrompt && (
            <button
              type="button"
              className="primary"
              data-testid="btn-install-pwa"
              onClick={async () => {
                try {
                  await installPrompt.prompt();
                } finally {
                  setInstallPrompt(null);
                }
              }}
            >
              📱 अ‍ॅप इंस्टॉल करा
            </button>
          )}
          {isFlagEnabled(prefs, 'voiceAndOcr') && (
            <button
              type="button"
              data-testid="btn-voice-quick"
              onClick={() => {
                setMoreSubTab('smart');
                dispatchNav({type: 'root', id: 'more'});
              }}
            >
              🎙️ आवाज/SMS
            </button>
          )}
          <button
            type="button"
            data-testid="btn-privacy"
            onClick={() => setPrefs({...prefs, hideAmounts: !prefs.hideAmounts})}
          >
            {prefs.hideAmounts ? 'रक्कम दाखवा' : 'रक्कम लपवा'}
          </button>
          <button type="button" data-testid="btn-notifications" onClick={() => dispatchNav({type: 'overlay', id: 'notifications'})}>
            सूचना{notifCount > 0 ? ` (${notifCount})` : ''}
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

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'home' && (() => {
        const health = computeBusinessHealth(portfolio, activeYm, todayIso);
        const monthExpected = portfolio.loans.filter(l => !l.meta.closed).reduce((s, l) => s + l.monthInterest, 0n);
        const monthCollected = portfolio.auditLog
          .filter(a => a.ym === activeYm && a.kind === 'collect' && (a.subKind === 'payment' || a.subKind === 'apply'))
          .reduce((s, a) => s + a.amountPaise, 0n);
        const colPct = monthExpected > 0n ? Math.min(100, Number((monthCollected * 100n) / monthExpected)) : 100;
        const pastDueAmt = portfolio.loans
          .filter(l => !l.meta.closed)
          .reduce((s, l) => s + l.duesByMonth.filter(d => d.month < activeYm).reduce((a, b) => a + b.due, 0n), 0n);
        const curDueAmt = portfolio.totalDue > pastDueAmt ? portfolio.totalDue - pastDueAmt : 0n;
        const dueSplitPct = portfolio.totalDue > 0n ? Number((curDueAmt * 100n) / portfolio.totalDue) : 100;

        return (
          <div className="stack" data-testid="dashboard-screen">
            {dashLayout.filter(sec => sec.visible).map(sec => {
              if (sec.id === 'modeStrip') {
                return (
                  <div key={sec.id} className="card row" style={{justifyContent: 'space-between'}}>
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
                      <button type="button" data-testid="btn-custom-dash" onClick={() => setShowCustomDashModal(true)}>कस्टम डॅशबोर्ड</button>
                    </div>
                    <input
                      aria-label="महिना"
                      type="month"
                      style={{maxWidth: 170}}
                      value={activeYm}
                      onChange={e => setActiveYm(e.target.value)}
                    />
                  </div>
                );
              }
              if (sec.id === 'alerts') {
                return (
                  <div key={sec.id} className="card row" style={{justifyContent: 'space-between', borderColor: urgentPromises.length ? 'var(--warn)' : undefined}}>
                    <div>
                      <strong>वायदा अलर्ट:</strong>{' '}
                      {urgentPromises.length > 0
                        ? `${urgentPromises.length} तातडीचे वायदे (एकूण ${allPendingPromises.length} बाकी)`
                        : `${allPendingPromises.length} आगामी वायदे`}
                    </div>
                    <div className="row">
                      <button type="button" data-testid="btn-promise-drawer" onClick={() => setShowPromiseDrawer(true)}>वायदे पॅनेल पहा</button>
                      <button type="button" data-testid="btn-recovery-queue" onClick={() => {setReportsSubTab('recovery'); dispatchNav({type: 'root', id: 'reports'});}}>
                        WA वसुली रांग
                      </button>
                    </div>
                  </div>
                );
              }
              if (sec.id === 'monthHero') {
                return (
                  <div key={sec.id} className="card row" style={{justifyContent: 'space-between'}}>
                    <strong>{activeYm} महिना नियंत्रण व अहवाल</strong>
                    <div className="row">
                      <button type="button" data-testid="dash-master-pdf" onClick={() => printHtmlA4(buildMasterMonthlyA4Html(portfolio, prefs, activeYm))}>मास्टर PDF</button>
                      <button type="button" data-testid="dash-detailed-pdf" onClick={() => printHtmlA4(buildDetailedMasterA4Html(portfolio, prefs, activeYm))}>विस्तृत PDF</button>
                      <button type="button" data-testid="dash-export-csv" onClick={() => exportMonthlyCsv(portfolio, activeYm)}>Excel / CSV</button>
                      {isFlagEnabled(prefs, 'monthActivity') && (
                        <button type="button" data-testid="dash-month-activity" onClick={() => dispatchNav({type: 'root', id: 'months'})}>मासिक नोंदी</button>
                      )}
                      <button type="button" data-testid="dash-day-summary" onClick={() => dispatchNav({type: 'root', id: 'day'})}>आजचा दिवस</button>
                    </div>
                  </div>
                );
              }
              if (sec.id === 'healthCard') {
                return (
                  <div key={sec.id} className="card stack" data-testid="dash-health-card">
                    <div className="row" style={{justifyContent: 'space-between'}}>
                      <div className="row">
                        <svg width="56" height="56" viewBox="0 0 36 36" aria-label="Health Score Ring">
                          <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(148,163,184,0.25)" strokeWidth="3.2" />
                          <circle
                            cx="18"
                            cy="18"
                            r="15.5"
                            fill="none"
                            stroke={health.color}
                            strokeWidth="3.2"
                            strokeDasharray={`${health.score} 100`}
                            transform="rotate(-90 18 18)"
                          />
                          <text x="18" y="21" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="currentColor">{health.score}</text>
                        </svg>
                        <div>
                          <strong>Business Health Score: {health.score}/100 ({health.grade})</strong>
                          <div style={{fontSize: 12, color: 'var(--muted)'}}>५ आर्थिक स्तंभांवर आधारित त्वरित आरोग्य अहवाल</div>
                        </div>
                      </div>
                    </div>
                    <div className="grid">
                      {health.pillars.map(p => (
                        <div key={p.label} className="info-box" style={{padding: 8}}>
                          <div style={{fontSize: 12}}><strong>{p.label}</strong> ({p.score}/{p.max})</div>
                          <div style={{fontSize: 11, color: 'var(--muted)'}}>{p.detail}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }
              if (sec.id === 'backupBar') {
                return (
                  <div key={sec.id} className="card row" style={{justifyContent: 'space-between', borderColor: exportAgeDays === null || exportAgeDays >= 7 ? 'var(--warn)' : undefined}}>
                    <span>
                      {exportAgeDays === null
                        ? 'साप्ताहिक Encrypted .vyaj बॅकअप अजून घेतलेला नाही.'
                        : `शेवटचा .vyaj बॅकअप: ${exportAgeDays} दिवसांपूर्वी`}
                    </span>
                    <button type="button" onClick={() => {setMoreSubTab('backup'); dispatchNav({type: 'root', id: 'more'});}}>बॅकअप Vault उघडा</button>
                  </div>
                );
              }
              if (sec.id === 'kpiPair') {
                return (
                  <div key={sec.id} className="grid">
                    <div className="card" style={{cursor: 'pointer'}} onClick={() => dispatchNav({type: 'root', id: 'customers'})}>
                      <small>एकूण मुद्दल ({portfolio.loans.filter(l => !l.meta.closed).length} सक्रिय)</small>
                      <div className="metric-val" data-testid="kpi-principal">{formatInr(portfolio.totalPrincipal, prefs.hideAmounts)}</div>
                    </div>
                    <div className="card" style={{cursor: 'pointer'}} onClick={() => dispatchNav({type: 'root', id: 'cashbook'})}>
                      <small>निव्वळ रोख + बँक (Net Liquid)</small>
                      <div className="metric-val" data-testid="kpi-liquid">{formatInr(portfolio.netLiquid, prefs.hideAmounts)}</div>
                    </div>
                    <div className="card" style={{cursor: 'pointer'}} onClick={() => dispatchNav({type: 'root', id: 'customers'})}>
                      <small>बाकी व्याज (Due)</small>
                      <div className="metric-val" data-testid="kpi-due">{formatInr(portfolio.totalDue, prefs.hideAmounts)}</div>
                    </div>
                    <div className="card" style={{cursor: 'pointer'}} onClick={() => dispatchNav({type: 'root', id: 'months'})}>
                      <small>एकूण व्याज उत्पन्न</small>
                      <div className="metric-val">{formatInr(portfolio.interestIncome, prefs.hideAmounts)}</div>
                    </div>
                    {isFlagEnabled(prefs, 'udhaari') && (
                      <div className="card" style={{cursor: 'pointer'}} onClick={() => dispatchNav({type: 'root', id: 'udhaari'})}>
                        <small>स्वतंत्र उधारी बाकी</small>
                        <div className="metric-val">{formatInr(portfolio.totalUdhaariOutstanding, prefs.hideAmounts)}</div>
                      </div>
                    )}
                  </div>
                );
              }
              if (sec.id === 'interestRing') {
                return (
                  <div key={sec.id} className="card row" style={{justifyContent: 'space-between'}}>
                    <div>
                      <strong>{activeYm} मासिक वसुली प्रगती ({colPct}%)</strong>
                      <div style={{fontSize: 12, color: 'var(--muted)'}}>
                        अपेक्षित व्याज: {formatInr(monthExpected, prefs.hideAmounts)} · जमा: {formatInr(monthCollected, prefs.hideAmounts)}
                      </div>
                    </div>
                    <div style={{width: 140, height: 10, borderRadius: 6, background: 'rgba(148,163,184,0.25)', overflow: 'hidden'}}>
                      <div style={{width: `${colPct}%`, height: '100%', background: 'var(--ok)'}} />
                    </div>
                  </div>
                );
              }
              if (sec.id === 'pendingRing') {
                return (
                  <div key={sec.id} className="card row" style={{justifyContent: 'space-between'}}>
                    <div>
                      <strong>थकबाकी विभागणी</strong>
                      <div style={{fontSize: 12, color: 'var(--muted)'}}>
                        मागील बाकी: {formatInr(pastDueAmt, prefs.hideAmounts)} · चालू महिना: {formatInr(curDueAmt, prefs.hideAmounts)}
                      </div>
                    </div>
                    <span className="pill">चालू हिस्सा {dueSplitPct}%</span>
                  </div>
                );
              }
              return (
                <div key={sec.id} className="card stack">
                  <strong>मुख्य कृती (Quick Actions & Modules)</strong>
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
                    {isFlagEnabled(prefs, 'analyticsCharts') && (
                      <button type="button" data-testid="dash-analytics" onClick={() => {setReportsSubTab('analytics'); dispatchNav({type: 'root', id: 'reports'});}}>Analytics · Risk · शोध</button>
                    )}
                    {isFlagEnabled(prefs, 'voiceAndOcr') && (
                      <button type="button" data-testid="dash-smart" onClick={() => {setMoreSubTab('smart'); dispatchNav({type: 'root', id: 'more'});}}>आवाज / SMS / OCR</button>
                    )}
                    {isFlagEnabled(prefs, 'systemGuardian') && (
                      <button type="button" data-testid="dash-guardian" onClick={() => {setMoreSubTab('guardian'); dispatchNav({type: 'root', id: 'more'});}}>System Guardian</button>
                    )}
                    <button type="button" data-testid="dash-calendar" onClick={() => {setReportsSubTab('calendar'); dispatchNav({type: 'root', id: 'reports'});}}>कॅलेंडर व FY</button>
                    <button type="button" data-testid="dash-guarantor" onClick={() => {setReportsSubTab('guarantor'); dispatchNav({type: 'root', id: 'reports'});}}>जामीनदार ३६०</button>
                    {isFlagEnabled(prefs, 'simulationMode') && (
                      <button type="button" data-testid="dash-simulation" onClick={() => {setReportsSubTab('sim'); dispatchNav({type: 'root', id: 'reports'});}}>Simulation</button>
                    )}
                    <button type="button" data-testid="dash-sync-drive" onClick={() => {setMoreSubTab('sync'); dispatchNav({type: 'root', id: 'more'});}}>Sync व Drive</button>
                    <button type="button" data-testid="dash-recycle" onClick={() => {setMoreSubTab('recycle'); dispatchNav({type: 'root', id: 'more'});}}>रीसायकल बिन व ऑडिट</button>
                    <button type="button" onClick={() => {setReportsSubTab('calc'); dispatchNav({type: 'root', id: 'reports'});}}>कॅल्क्युलेटर</button>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}

      {portfolio && nav.screen.kind === 'root' && (nav.screen.id === 'customers' || nav.screen.id === 'new') && (
        <CustomersListScreen
          loans={portfolio.loans}
          activeYm={activeYm}
          hideAmounts={prefs.hideAmounts}
          defaultRate={prefs.defaultRate}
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
            key={currentLoan.id}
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
          prefs={prefs}
          hideAmounts={prefs.hideAmounts}
          onCommit={handleCommit}
          onSaveUdhaariMeta={updateUdhaariMeta}
          onSaveConvertedLoanMeta={updateCustomerMeta}
          onOpenLoan={id => dispatchNav({type: 'customer', id})}
        />
      )}

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'cashbook' && (
        <CashbookScreen
          portfolio={portfolio}
          activeYm={activeYm}
          hideAmounts={prefs.hideAmounts}
          onCommit={handleCommit}
        />
      )}

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'day' && (
        <Suspense fallback={<div className="card">लोड होत आहे...</div>}>
          <DaySummaryScreen
            portfolio={portfolio}
            prefs={prefs}
            hideAmounts={prefs.hideAmounts}
            onOpenCustomer={id => dispatchNav({type: 'customer', id})}
          />
        </Suspense>
      )}

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'months' && (
        <Suspense fallback={<div className="card">लोड होत आहे...</div>}>
          <MonthActivityScreen
            portfolio={portfolio}
            activeYm={activeYm}
            prefs={prefs}
            hideAmounts={prefs.hideAmounts}
            onOpenCustomer={id => dispatchNav({type: 'customer', id})}
          />
        </Suspense>
      )}

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'reports' && (
        <div className="stack">
          <div className="tabs">
            <button type="button" className={reportsSubTab === 'calc' ? 'active' : ''} onClick={() => setReportsSubTab('calc')}>व्याज व EMI कॅल्क्युलेटर</button>
            {isFlagEnabled(prefs, 'analyticsCharts') && (
              <button type="button" data-testid="subtab-analytics" className={reportsSubTab === 'analytics' ? 'active' : ''} onClick={() => setReportsSubTab('analytics')}>Analytics · Risk · शोध</button>
            )}
            <button type="button" data-testid="subtab-recovery" className={reportsSubTab === 'recovery' ? 'active' : ''} onClick={() => setReportsSubTab('recovery')}>WA वसुली रांग</button>
            <button type="button" data-testid="subtab-calendar" className={reportsSubTab === 'calendar' ? 'active' : ''} onClick={() => setReportsSubTab('calendar')}>कॅलेंडर व FY</button>
            <button type="button" data-testid="subtab-guarantor" className={reportsSubTab === 'guarantor' ? 'active' : ''} onClick={() => setReportsSubTab('guarantor')}>जामीनदार ३६०</button>
            {isFlagEnabled(prefs, 'simulationMode') && (
              <button type="button" data-testid="subtab-sim" className={reportsSubTab === 'sim' ? 'active' : ''} onClick={() => setReportsSubTab('sim')}>Simulation</button>
            )}
          </div>
          {reportsSubTab === 'calc' && <ToolsScreen hideAmounts={prefs.hideAmounts} />}
          <Suspense fallback={<div className="card">लोड होत आहे...</div>}>
            {reportsSubTab === 'analytics' && (
              <AnalyticsRiskSearchScreen
                portfolio={portfolio}
                activeYm={activeYm}
                hideAmounts={prefs.hideAmounts}
                onOpenCustomer={id => dispatchNav({type: 'customer', id})}
                onNavigateRoot={r => dispatchNav({type: 'root', id: r})}
              />
            )}
            {reportsSubTab === 'recovery' && (
              <RecoveryQueueScreen
                portfolio={portfolio}
                prefs={prefs}
                activeYm={activeYm}
                hideAmounts={prefs.hideAmounts}
                onOpenCustomer={id => dispatchNav({type: 'customer', id})}
              />
            )}
            {reportsSubTab === 'calendar' && (
              <CalendarAndFyScreen
                portfolio={portfolio}
                prefs={prefs}
                activeYm={activeYm}
                hideAmounts={prefs.hideAmounts}
                onOpenCustomer={id => dispatchNav({type: 'customer', id})}
              />
            )}
            {reportsSubTab === 'guarantor' && (
              <GuarantorExplorerScreen
                portfolio={portfolio}
                hideAmounts={prefs.hideAmounts}
                onOpenCustomer={id => dispatchNav({type: 'customer', id})}
              />
            )}
            {reportsSubTab === 'sim' && (
              <SimulationSandboxScreen
                rawLog={rawLog}
                portfolio={portfolio}
                activeYm={activeYm}
                hideAmounts={prefs.hideAmounts}
              />
            )}
          </Suspense>
        </div>
      )}

      {portfolio && nav.screen.kind === 'root' && nav.screen.id === 'more' && (
        <div className="stack">
          <div className="tabs">
            <button type="button" className={moreSubTab === 'backup' ? 'active' : ''} onClick={() => setMoreSubTab('backup')}>बॅकअप व सेटिंग्ज</button>
            <button type="button" data-testid="subtab-sync" className={moreSubTab === 'sync' ? 'active' : ''} onClick={() => setMoreSubTab('sync')}>Sync व Drive</button>
            {isFlagEnabled(prefs, 'voiceAndOcr') && (
              <button type="button" data-testid="subtab-smart" className={moreSubTab === 'smart' ? 'active' : ''} onClick={() => setMoreSubTab('smart')}>मराठी आवाज / SMS / OCR</button>
            )}
            {isFlagEnabled(prefs, 'systemGuardian') && (
              <button type="button" data-testid="subtab-guardian" className={moreSubTab === 'guardian' ? 'active' : ''} onClick={() => setMoreSubTab('guardian')}>System Guardian</button>
            )}
            <button type="button" data-testid="subtab-recycle" className={moreSubTab === 'recycle' ? 'active' : ''} onClick={() => setMoreSubTab('recycle')}>रीसायकल व ऑडिट</button>
          </div>
          {moreSubTab === 'backup' && (
            <BackupSettingsScreen
              runtime={runtime}
              portfolio={portfolio}
              activeYm={activeYm}
              prefs={prefs}
              onUpdatePrefs={setPrefs}
              onRequestCriticalPin={requestCriticalPin}
              onLockNow={lockNow}
              onReloadLedger={() => loadLedger(runtime)}
            />
          )}
          <Suspense fallback={<div className="card">लोड होत आहे...</div>}>
            {moreSubTab === 'sync' && (
              <CloudSyncAndDrivePanel
                runtime={runtime}
                rawLog={rawLog}
                portfolio={portfolio}
                prefs={prefs}
                onUpdatePrefs={setPrefs}
                onRequestCriticalPin={requestCriticalPin}
              />
            )}
            {moreSubTab === 'smart' && (
              <SmartToolsScreen
                portfolio={portfolio}
                activeYm={activeYm}
                hideAmounts={prefs.hideAmounts}
                onCommit={handleCommit}
                onOpenCustomer={id => dispatchNav({type: 'customer', id})}
              />
            )}
            {moreSubTab === 'guardian' && (
              <SystemGuardianScreen
                rawLog={rawLog}
                portfolio={portfolio}
                prefs={prefs}
                activeYm={activeYm}
                hideAmounts={prefs.hideAmounts}
              />
            )}
            {moreSubTab === 'recycle' && (
              <RecycleAndAuditScreen
                portfolio={portfolio}
                customerMeta={customerMeta}
                udhaariMeta={udhaariMeta}
                hideAmounts={prefs.hideAmounts}
                onSaveCustomerMetaMap={replaceCustomerMetaMap}
                onSaveUdhaariMetaMap={replaceUdhaariMetaMap}
                onRequestCriticalPin={requestCriticalPin}
              />
            )}
          </Suspense>
        </div>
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
                  {(['home', 'day', 'months', 'customers', 'collection', 'udhaari', 'cashbook', 'reports', 'more'] as Root[]).map(r => (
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
                <div className="info-box">
                  {portfolio && portfolio.totalDue > 0n
                    ? `एकूण थकीत व्याज: ${formatInr(portfolio.totalDue, prefs.hideAmounts)}`
                    : 'सध्या कोणतीही तातडीची व्याज थकबाकी नाही.'}
                </div>
                <div className="info-box">
                  वायदे: {urgentPromises.length} आजचे/थकीत (एकूण {allPendingPromises.length}) · {activeYm} व्याज बाकी आकारणी: {unassessedCount} खाती
                </div>
                <div className="info-box">
                  साप्ताहिक बॅकअप: {exportAgeDays === null ? 'अजून घेतलेला नाही' : `${exportAgeDays} दिवसांपूर्वी`}
                </div>
                <div className="row">
                  <button type="button" onClick={() => {dispatchNav({type: 'close'}); setShowPromiseDrawer(true);}}>वायदे पहा</button>
                  <button type="button" className="primary" onClick={() => {setReportsSubTab('recovery'); dispatchNav({type: 'root', id: 'reports'});}}>WA वसुली रांग</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {showCustomDashModal && (
        <div className="modal-backdrop" onClick={() => setShowCustomDashModal(false)}>
          <div className="modal-card stack" data-testid="custom-dash-modal" onClick={e => e.stopPropagation()}>
            <div className="row" style={{justifyContent: 'space-between'}}>
              <strong>कस्टम डॅशबोर्ड लेआउट</strong>
              <button type="button" onClick={() => setShowCustomDashModal(false)}>बंद</button>
            </div>
            <div className="stack" style={{maxHeight: '55vh', overflowY: 'auto'}}>
              {dashLayout.map((sec, idx) => (
                <div key={sec.id} className="list-item">
                  <label className="row" style={{cursor: 'pointer'}}>
                    <input
                      type="checkbox"
                      checked={sec.visible}
                      onChange={e => {
                        const next = dashLayout.map((x, i) => i === idx ? {...x, visible: e.target.checked} : x);
                        setDashLayout(next);
                        saveDashboardLayout(next, DEFAULT_OWNER);
                      }}
                    />
                    <span>{sec.label}</span>
                  </label>
                  <div className="row">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => {
                        const next = [...dashLayout];
                        const prevItem = next[idx - 1];
                        const curItem = next[idx];
                        if (prevItem && curItem) {
                          next[idx - 1] = curItem;
                          next[idx] = prevItem;
                          setDashLayout(next);
                          saveDashboardLayout(next, DEFAULT_OWNER);
                        }
                      }}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      disabled={idx === dashLayout.length - 1}
                      onClick={() => {
                        const next = [...dashLayout];
                        const curItem = next[idx];
                        const nextItem = next[idx + 1];
                        if (curItem && nextItem) {
                          next[idx + 1] = curItem;
                          next[idx] = nextItem;
                          setDashLayout(next);
                          saveDashboardLayout(next, DEFAULT_OWNER);
                        }
                      }}
                    >
                      ▼
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                const reset = DEFAULT_DASH_SECTIONS.map(s => ({...s}));
                setDashLayout(reset);
                saveDashboardLayout(reset, DEFAULT_OWNER);
              }}
            >
              डीफॉल्ट लेआउट करा
            </button>
          </div>
        </div>
      )}

      {showPromiseDrawer && (
        <div className="modal-backdrop" onClick={() => setShowPromiseDrawer(false)}>
          <div className="modal-card stack" data-testid="promise-drawer-modal" onClick={e => e.stopPropagation()}>
            <div className="row" style={{justifyContent: 'space-between'}}>
              <strong>वायदे अलर्ट पॅनेल ({allPendingPromises.length})</strong>
              <button type="button" onClick={() => setShowPromiseDrawer(false)}>बंद</button>
            </div>
            {allPendingPromises.length === 0 ? (
              <div className="info-box">सध्या कोणतेही प्रलंबित वायदे नाहीत.</div>
            ) : (
              <div className="stack" style={{maxHeight: '55vh', overflowY: 'auto'}}>
                {allPendingPromises.map(({loan, promise, overdue, isToday}) => (
                  <div key={promise.id} className="list-item">
                    <div>
                      <strong>{loan.meta.name}</strong>{' '}
                      <span className="badge" style={{borderColor: overdue ? 'var(--danger)' : isToday ? 'var(--warn)' : undefined}}>
                        {overdue ? 'थकीत' : isToday ? 'आज' : 'आगामी'} · {promise.date}
                      </span>
                      <div style={{fontSize: 12, color: 'var(--muted)'}}>
                        अपेक्षित: {formatInr(BigInt(promise.amountPaise), prefs.hideAmounts)} · {promise.note || 'वायदा'}
                      </div>
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => updateCustomerMeta({
                          ...loan.meta,
                          promises: loan.meta.promises.map(p => p.id === promise.id ? {...p, status: 'done'} : p)
                        })}
                      >
                        पूर्ण ✓
                      </button>
                      <button type="button" onClick={() => {setShowPromiseDrawer(false); dispatchNav({type: 'customer', id: loan.id});}}>कार्ड</button>
                    </div>
                  </div>
                ))}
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

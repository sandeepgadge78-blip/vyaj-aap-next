import {useEffect, useState, type ChangeEvent} from 'react';
import {simpleInterest} from '@vyaj/finance/core.js';
import {emi, type EmiRow} from '@vyaj/finance/calculators.js';
import {createBackupRecoveryKey, deriveRestoreLedgerKey} from '@vyaj/backup/browser-archive.mjs';
import {decryptLegacyBackupEnvelope, planLegacyMigration} from '@vyaj/data/legacy-migration.mjs';
import {
  ALWAYS_ON_GUARDS,
  isFlagEnabled,
  markLastExportNow,
  saveRestoredLedgerKey,
  type AppPreferences,
  type FeatureFlagKey,
  type OperatingMode,
  type PortfolioView,
  type UnlockedRuntime
} from '../engine.js';
import {currentYmIst, formatInr, parseRateStrict, parseRupeesStrict, shiftIsoDate, todayIst} from '../money.js';
import {buildDetailedMasterA4Html, exportAuditCsv, exportCashbookCsv, exportMonthlyCsv, printHtmlA4} from '../reports.js';

export function ToolsScreen({hideAmounts}: {hideAmounts: boolean}) {
  const [pStr, setPStr] = useState('50000');
  const [rStr, setRStr] = useState('2');
  const [period, setPeriod] = useState<'monthly' | 'daily' | 'yearly'>('monthly');
  const [useDates, setUseDates] = useState(false);
  const [fromDate, setFromDate] = useState(() => shiftIsoDate(todayIst(), -30));
  const [toDate, setToDate] = useState(() => todayIst());
  const [countStr, setCountStr] = useState('1');
  const [quoteCopied, setQuoteCopied] = useState(false);
  const [emiPrin, setEmiPrin] = useState('100000');
  const [emiRate, setEmiRate] = useState('2');
  const [emiMonths, setEmiMonths] = useState('12');
  const [emiMethod, setEmiMethod] = useState<'reducing' | 'flat'>('reducing');

  const computedDays = Math.max(0, Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000));

  let intOut: {value: bigint; detail: string} | {error: string};
  try {
    const p = parseRupeesStrict(pStr);
    const r = parseRateStrict(rStr);
    if (useDates) {
      const effectivePeriod = period === 'monthly' ? 'yearly' : period;
      intOut = {value: simpleInterest(p, r, effectivePeriod, computedDays), detail: `${computedDays} दिवस (${effectivePeriod})`};
    } else {
      const c = Number(countStr);
      if (!Number.isInteger(c) || c < 0 || c > 110000) throw new RangeError('वैध संख्या टाका');
      intOut = {value: simpleInterest(p, r, period, c), detail: `${c} ${period === 'monthly' ? 'महिने' : 'दिवस'}`};
    }
  } catch (e) {
    intOut = {error: e instanceof Error ? e.message : 'अवैध माहिती'};
  }

  let emiOut: ReturnType<typeof emi> | {error: string};
  try {
    const p = parseRupeesStrict(emiPrin);
    const r = parseRateStrict(emiRate);
    const m = Number(emiMonths);
    emiOut = emi(p, r, m, emiMethod);
  } catch (e) {
    emiOut = {error: e instanceof Error ? e.message : 'अवैध माहिती'};
  }

  return (
    <div className="stack" data-testid="tools-screen">
      <div className="card stack">
        <strong>अचूक BigInt व्याज अंदाज (Interest Preview)</strong>
        <div className="form-grid">
          <div className="field"><label>मुद्दल (₹)</label><input data-testid="calc-prin" value={pStr} onChange={e => setPStr(e.target.value)} /></div>
          <div className="field"><label>दर (%)</label><input data-testid="calc-rate" value={rStr} onChange={e => setRStr(e.target.value)} /></div>
          <div className="field">
            <label>कालावधी प्रकार</label>
            <select value={period} onChange={e => setPeriod(e.target.value as 'monthly' | 'daily' | 'yearly')}>
              <option value="monthly">मासिक (महिने)</option>
              <option value="daily">दैनिक (दिवस)</option>
              <option value="yearly">वार्षिक Actual/365 (दिवस)</option>
            </select>
          </div>
          <div className="field"><label>{period === 'monthly' && !useDates ? 'महिने' : 'दिवस'}</label><input value={useDates ? String(computedDays) : countStr} disabled={useDates} onChange={e => setCountStr(e.target.value)} /></div>
        </div>
        <label className="row" style={{cursor: 'pointer'}}>
          <input type="checkbox" style={{width: 'auto'}} checked={useDates} onChange={e => setUseDates(e.target.checked)} />
          <span>दोन तारखांमधील अचूक दिवस मोजा ({fromDate} ते {toDate})</span>
        </label>
        {useDates && (
          <div className="form-grid">
            <div className="field"><label>सुरुवात दिनांक</label><input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} /></div>
            <div className="field"><label>शेवट दिनांक</label><input type="date" value={toDate} onChange={e => setToDate(e.target.value)} /></div>
          </div>
        )}
        {'value' in intOut ? (
          <div className="info-box row" style={{justifyContent: 'space-between'}} data-testid="calc-int-result">
            <span>अपेक्षित व्याज ({intOut.detail}): <strong>{formatInr(intOut.value, hideAmounts)}</strong></span>
            <button
              type="button"
              onClick={() => {
                const txt = `मुद्दल ₹${pStr} @ ${rStr}% (${intOut.detail}) = व्याज ${formatInr(intOut.value, false)}`;
                void navigator.clipboard?.writeText(txt).catch(() => {});
                setQuoteCopied(true);
                setTimeout(() => setQuoteCopied(false), 1800);
              }}
            >
              {quoteCopied ? 'कॉपी झाले ✓' : 'कोटेशन कॉपी'}
            </button>
          </div>
        ) : (
          <div className="error-box">{intOut.error}</div>
        )}
      </div>

      <div className="card stack">
        <strong>अचूक BigInt EMI कॅल्क्युलेटर</strong>
        <div className="form-grid">
          <div className="field"><label>कर्ज रक्कम (₹)</label><input value={emiPrin} onChange={e => setEmiPrin(e.target.value)} /></div>
          <div className="field"><label>मासिक दर (%)</label><input value={emiRate} onChange={e => setEmiRate(e.target.value)} /></div>
          <div className="field"><label>महिने (1–360)</label><input value={emiMonths} onChange={e => setEmiMonths(e.target.value)} /></div>
          <div className="field">
            <label>पद्धत</label>
            <select value={emiMethod} onChange={e => setEmiMethod(e.target.value as 'reducing' | 'flat')}>
              <option value="reducing">Reducing</option>
              <option value="flat">Flat</option>
            </select>
          </div>
        </div>
        {'schedule' in emiOut ? (
          <div className="stack">
            <div className="info-box" data-testid="calc-emi-result">
              मासिक EMI: <strong>{formatInr(emiOut.nominal, hideAmounts)}</strong> · एकूण व्याज: {formatInr(emiOut.totalInterest, hideAmounts)} · एकूण परतफेड: {formatInr(emiOut.totalPayable, hideAmounts)}
            </div>
            <div style={{maxHeight: 220, overflowY: 'auto'}}>
              <table>
                <thead><tr><th>महिना</th><th>हप्ता</th><th>मुद्दल</th><th>व्याज</th><th>बाकी</th></tr></thead>
                <tbody>
                  {emiOut.schedule.slice(0, 24).map((r: EmiRow) => (
                    <tr key={r.month}>
                      <td>{r.month}</td>
                      <td>{formatInr(r.payment, hideAmounts)}</td>
                      <td>{formatInr(r.principal, hideAmounts)}</td>
                      <td>{formatInr(r.interest, hideAmounts)}</td>
                      <td>{formatInr(r.balance, hideAmounts)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="error-box">{emiOut.error}</div>
        )}
      </div>
    </div>
  );
}

interface BackupSettingsProps {
  runtime: UnlockedRuntime;
  portfolio?: PortfolioView | null;
  activeYm?: string;
  prefs: AppPreferences;
  onUpdatePrefs: (next: AppPreferences) => void;
  onRequestCriticalPin: (title: string) => Promise<string | null>;
  onLockNow: () => void;
  onReloadLedger: () => Promise<void>;
}

export function BackupSettingsScreen({
  runtime,
  portfolio = null,
  activeYm = currentYmIst(),
  prefs,
  onUpdatePrefs,
  onRequestCriticalPin,
  onLockNow,
  onReloadLedger
}: BackupSettingsProps) {
  const [secret, setSecret] = useState('');
  const [vaultInfo, setVaultInfo] = useState<Awaited<ReturnType<typeof runtime.handle.backup.vault.status>> | null>(null);
  const [vaultEntries, setVaultEntries] = useState<Awaited<ReturnType<typeof runtime.handle.backup.vault.listEntries>>>([]);
  const [autoScheduleActive, setAutoScheduleActive] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [legacyPass, setLegacyPass] = useState('');
  const [migrationReport, setMigrationReport] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  async function refreshVault() {
    try {
      const [st, entries] = await Promise.all([
        runtime.handle.backup.vault.status(),
        runtime.handle.backup.vault.listEntries()
      ]);
      setVaultInfo(st);
      setVaultEntries(entries);
    } catch {
      // ignore if closed
    }
  }

  useEffect(() => {
    void refreshVault();
  }, []);

  async function handleExport() {
    setErrMsg(null); setStatusMsg(null);
    try {
      const useSecret = secret.trim() || createBackupRecoveryKey();
      if (!secret.trim()) setSecret(useSecret);
      const plan = await runtime.handle.backup.prepareExport(useSecret);
      const pin = await onRequestCriticalPin('Encrypted .vyaj बॅकअप Export साठी PIN टाका');
      if (!pin) return;
      const permit = await runtime.authorizeCritical('export', plan.digest, pin);
      const blob = plan.download(permit);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vyaj-backup-${currentYmIst()}.vyaj`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      markLastExportNow(runtime.owner);
      setStatusMsg(`Encrypted बॅकअप डाउनलोड झाला (${plan.summary.confirmedEvents} events). Recovery Key जपून ठेवा!`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Export अयशस्वी');
    }
  }

  async function handleSaveVaultTier(tier: 'manual' | 'emergency') {
    setErrMsg(null); setStatusMsg(null);
    try {
      const useSecret = secret.trim();
      if (!/^[0-9a-f]{64}$/.test(useSecret)) throw new Error('कृपया ६४-hex Recovery Key टाका (किंवा Generate दाबा).');
      const plan = await runtime.handle.backup.vault.prepareSaveCopy(useSecret, tier);
      const pin = await onRequestCriticalPin(`${tier === 'emergency' ? 'Emergency' : 'Manual'} Local Vault प्रतीसाठी PIN टाका`);
      if (!pin) return;
      const permit = await runtime.authorizeCritical('export', plan.digest, pin);
      const saved = await plan.save(permit);
      await refreshVault();
      setStatusMsg(`${tier} प्रत Local Vault मध्ये जतन झाली (${saved.businessDate}).`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Vault save अयशस्वी');
    }
  }

  async function handleFinalizeMonth() {
    setErrMsg(null); setStatusMsg(null);
    try {
      const useSecret = secret.trim();
      if (!/^[0-9a-f]{64}$/.test(useSecret)) throw new Error('कृपया ६४-hex Recovery Key टाका.');
      const ym = currentYmIst();
      const plan = await runtime.handle.backup.vault.prepareMonthlyFinal(useSecret, ym, {pruneRedundant: false});
      const pin = await onRequestCriticalPin(`${ym} कायमस्वरूपी मासिक प्रतीसाठी PIN टाका`);
      if (!pin) return;
      const permit = await runtime.authorizeCritical('month-close', plan.digest, pin);
      const res = await plan.finalize(permit);
      await refreshVault();
      setStatusMsg(`${res.month} कायमस्वरूपी प्रत पडताळून जतन झाली.`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Monthly permanent अयशस्वी');
    }
  }

  async function handleStartAutoSchedule() {
    setErrMsg(null); setStatusMsg(null);
    try {
      const useSecret = secret.trim();
      if (!/^[0-9a-f]{64}$/.test(useSecret)) throw new Error('५-तास ऑटो बॅकअपसाठी ६४-hex Recovery Key टाका.');
      const plan = await runtime.handle.backup.vault.prepareSchedule(useSecret, err => {
        setErrMsg(`Auto-Vault त्रुटी: ${err.message}`);
      });
      const pin = await onRequestCriticalPin('५-तास Auto-Vault वेळापत्रक सुरू करण्यासाठी PIN टाका');
      if (!pin) return;
      const permit = await runtime.authorizeCritical('export', plan.digest, pin);
      const res = await plan.start(permit);
      setAutoScheduleActive(true);
      await refreshVault();
      setStatusMsg(`५-तास Auto-Vault सुरू (${res.status})!`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Auto-Vault सुरू अयशस्वी');
    }
  }

  async function handleToggleHalfMonthly() {
    if (!vaultInfo) return;
    setErrMsg(null); setStatusMsg(null);
    try {
      const useSecret = secret.trim();
      if (!/^[0-9a-f]{64}$/.test(useSecret)) throw new Error('Half-Monthly नियम बदलण्यासाठी ६४-hex Key टाका.');
      const nextVal = !vaultInfo.halfMonthlyEnabled;
      const plan = await runtime.handle.backup.vault.prepareConfigureRetention(useSecret, {halfMonthlyEnabled: nextVal});
      const pin = await onRequestCriticalPin(`Half-Monthly (१५ तारीख) चेकपॉइंट ${nextVal ? 'सुरू' : 'बंद'} करण्यासाठी PIN टाका`);
      if (!pin) return;
      const permit = await runtime.authorizeCritical('export', plan.digest, pin);
      await plan.apply(permit);
      await refreshVault();
      setStatusMsg(`Half-Monthly चेकपॉइंट ${nextVal ? 'सुरू' : 'बंद'} केला.`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Retention बदल अयशस्वी');
    }
  }

  async function handlePruneMonth() {
    setErrMsg(null); setStatusMsg(null);
    try {
      const useSecret = secret.trim();
      if (!/^[0-9a-f]{64}$/.test(useSecret)) throw new Error('Prune साठी ६४-hex Key टाका.');
      const plan = await runtime.handle.backup.vault.preparePruneMonth(useSecret, activeYm);
      const pin = await onRequestCriticalPin(`${activeYm} मधील जुन्या तात्पुरत्या प्रती सुरक्षित साफ करण्यासाठी PIN टाका`);
      if (!pin) return;
      const permit = await runtime.authorizeCritical('month-close', plan.digest, pin);
      const res = await plan.prune(permit);
      await refreshVault();
      setStatusMsg(`${res.month} मधील ${res.deletedTimes.length} जुन्या तात्पुरत्या प्रती काढल्या (कायमची प्रत सुरक्षित).`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Prune अयशस्वी (प्रथम Monthly Final प्रत जतन करा)');
    }
  }

  async function handleDownloadVaultEntry(time: number, label: string) {
    setErrMsg(null); setStatusMsg(null);
    try {
      const plan = await runtime.handle.backup.vault.prepareDownload(time);
      const pin = await onRequestCriticalPin(`Vault प्रत (${label}) डाउनलोड करण्यासाठी PIN टाका`);
      if (!pin) return;
      const permit = await runtime.authorizeCritical('export', plan.digest, pin);
      const blob = plan.download(permit);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vyaj-vault-${label}.vyaj`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatusMsg(`Vault प्रत डाउनलोड झाली: vyaj-vault-${label}.vyaj`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Vault डाउनलोड अयशस्वी');
    }
  }

  async function handleRestore() {
    setErrMsg(null); setStatusMsg(null);
    try {
      if (!restoreFile) throw new Error('प्रथम .vyaj बॅकअप फाइल निवडा.');
      const useSecret = secret.trim();
      if (!/^[0-9a-f]{64}$/.test(useSecret)) throw new Error('Restore साठी ६४-hex Recovery Key टाका.');
      const derivedKey = await deriveRestoreLedgerKey(restoreFile, useSecret, runtime.owner, 'ledger');
      await saveRestoredLedgerKey(derivedKey, runtime.owner);
      const preview = await runtime.handle.backup.previewRestore(restoreFile, useSecret);
      const pin = await onRequestCriticalPin(`Restore लागू करण्यासाठी PIN टाका (${preview.summary.confirmedEvents} events)`);
      if (!pin) return;
      const permit = await runtime.authorizeCritical('restore', preview.digest, pin);
      await preview.apply(permit);
      await onReloadLedger();
      setStatusMsg('बॅकअप यशस्वीरीत्या Restore झाला!');
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Restore अयशस्वी');
    }
  }

  async function handleLegacyDryRun(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrMsg(null); setMigrationReport(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const image = parsed.v === 16 || parsed.v === 12
        ? (await decryptLegacyBackupEnvelope(parsed, legacyPass)).payload
        : parsed;
      const plan = await planLegacyMigration(image);
      const errPreview = plan.errors.length ? ` | Errors: ${plan.errors.slice(0, 5).join('; ')}` : '';
      const warnPreview = plan.warnings.length ? ` | Warnings: ${plan.warnings.slice(0, 5).join('; ')}` : '';
      setMigrationReport(
        `Dry-Run ${plan.ok ? 'PASS' : 'FAIL'} · Borrowers: ${plan.summary.borrowers} · Udhaari: ${plan.summary.udhaari} · Cashbook: ${plan.summary.cashbookEntries} · Warnings: ${plan.warnings.length} · Errors: ${plan.errors.length}${errPreview}${warnPreview}`
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Legacy Migration Dry-Run अयशस्वी');
    }
  }

  const flagList: [FeatureFlagKey, string][] = [
    ['udhaari', 'उधारी व्यवस्थापन'],
    ['cashbook', 'कॅशबुक'],
    ['bankingV16Controls', 'V16 मुद्दल/दर/वॉलेट नियंत्रण'],
    ['interestPreview', 'व्याज अंदाज'],
    ['emiCalculator', 'EMI कॅल्क्युलेटर'],
    ['analyticsCharts', 'Analytics व Risk'],
    ['systemGuardian', 'System Guardian'],
    ['timeMachine', 'Time Machine'],
    ['simulationMode', 'Simulation (What-If)']
  ];

  async function handleSafeCacheClean() {
    setErrMsg(null); setStatusMsg(null);
    try {
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
        setStatusMsg(`अनावश्यक कॅशे (${keys.length}) सुरक्षितपणे साफ केला (तुमचे खातेबुक सुरक्षित आहे).`);
      } else {
        setStatusMsg('कॅशे API उपलब्ध नाही; खातेबुक सुरक्षित आहे.');
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'कॅशे साफ करण्यात त्रुटी');
    }
  }

  return (
    <div className="stack" data-testid="settings-screen">
      {errMsg && <div className="error-box">{errMsg}</div>}
      {statusMsg && <div className="info-box">{statusMsg}</div>}

      <div className="card stack">
        <strong>व्यवसाय प्रोफाइल, डिफॉल्ट व्याजदर व UPI ID</strong>
        <div className="form-grid">
          <div className="field"><label>व्यवसायाचे नाव</label><input value={prefs.bizName} onChange={e => onUpdatePrefs({...prefs, bizName: e.target.value})} /></div>
          <div className="field"><label>मालकाचे नाव</label><input value={prefs.ownerName} onChange={e => onUpdatePrefs({...prefs, ownerName: e.target.value})} /></div>
          <div className="field"><label>UPI ID</label><input data-testid="settings-upi-id" placeholder="name@upi" value={prefs.upiId} onChange={e => onUpdatePrefs({...prefs, upiId: e.target.value})} /></div>
          <div className="field"><label>डीफॉल्ट मासिक दर (%)</label><input data-testid="settings-default-rate" value={prefs.defaultRate} onChange={e => onUpdatePrefs({...prefs, defaultRate: e.target.value})} /></div>
        </div>
        <label className="row" style={{cursor: 'pointer'}}>
          <input type="checkbox" style={{width: 'auto'}} checked={prefs.autoCashbookLink} onChange={e => onUpdatePrefs({...prefs, autoCashbookLink: e.target.checked})} />
          <span>ऑटो डबल-एंट्री कॅशबुक लिंकिंग (रोख/बँक/UPI अचूक नोंद)</span>
        </label>
      </div>

      <div className="card stack">
        <strong>Encrypted Backup & Local Retention Vault (VYAJBKP1)</strong>
        <div className="field">
          <label>६४-Hex Recovery Key (Browser मध्ये जतन होत नाही — सुरक्षित लिहून ठेवा)</label>
          <div className="row">
            <input data-testid="backup-secret" value={secret} onChange={e => setSecret(e.target.value)} placeholder="64 hex characters..." />
            <button type="button" onClick={() => setSecret(createBackupRecoveryKey())}>नवीन Key तयार करा</button>
          </div>
        </div>
        <div className="row">
          <button type="button" className="primary" data-testid="btn-export-vyaj" onClick={handleExport}>.vyaj फाइल Export</button>
          <button type="button" data-testid="btn-vault-manual" onClick={() => handleSaveVaultTier('manual')}>Manual Vault प्रत</button>
          <button type="button" onClick={() => handleSaveVaultTier('emergency')}>Emergency Vault प्रत</button>
          <button type="button" onClick={handleFinalizeMonth}>मासिक कायमस्वरूपी (Monthly Final)</button>
          <button type="button" data-testid="btn-vault-prune" onClick={handlePruneMonth}>{activeYm} जुन्या प्रती Prune</button>
        </div>
        <div className="row">
          {!autoScheduleActive ? (
            <button type="button" data-testid="btn-vault-schedule" onClick={handleStartAutoSchedule}>५-तास Auto-Vault सुरू करा</button>
          ) : (
            <button type="button" onClick={() => {runtime.handle.backup.vault.stop(); setAutoScheduleActive(false);}}>Auto-Vault थांबवा</button>
          )}
          {vaultInfo && (
            <button type="button" data-testid="btn-half-monthly-toggle" onClick={handleToggleHalfMonthly}>
              १५-तारीख Half-Monthly: {vaultInfo.halfMonthlyEnabled ? 'चालू ✓' : 'बंद'}
            </button>
          )}
        </div>
        {vaultInfo && (
          <div style={{fontSize: '0.85rem', color: 'var(--muted)'}} data-testid="vault-status-summary">
            Vault प्रती: एकूण {vaultInfo.counts.total ?? 0} (Latest: {vaultInfo.counts.latest ?? 0}, Permanent: {Object.keys(vaultInfo.permanentMonths).length}, Half-Monthly: {Object.keys(vaultInfo.halfMonthlyMonths).length})
          </div>
        )}
        {vaultEntries.length > 0 && (
          <div className="stack" data-testid="vault-entries-list" style={{maxHeight: 200, overflowY: 'auto'}}>
            {vaultEntries.slice(0, 10).map(v => (
              <div key={v.time} className="list-item">
                <span>
                  <strong>{v.tier}</strong> · {v.month} · {v.businessDate} · <code>{v.fingerprint.slice(0, 10)}</code>
                </span>
                <button type="button" data-testid={`vault-dl-${v.tier}`} onClick={() => handleDownloadVaultEntry(v.time, `${v.tier}-${v.businessDate}`)}>
                  डाउनलोड (.vyaj)
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="row">
          <input type="file" accept=".vyaj,application/octet-stream" onChange={e => setRestoreFile(e.target.files?.[0] ?? null)} />
          <button type="button" className="danger" onClick={handleRestore}>निवडलेली .vyaj फाइल Restore करा</button>
        </div>
      </div>

      {portfolio && (
        <div className="card stack" data-testid="export-reports-hub">
          <strong>संपूर्ण अहवाल व CSV Export केंद्र ({activeYm})</strong>
          <div className="row">
            <button type="button" data-testid="btn-detailed-master-pdf" onClick={() => printHtmlA4(buildDetailedMasterA4Html(portfolio, prefs, activeYm))}>विस्तृत पोर्टफोलिओ PDF</button>
            <button type="button" data-testid="btn-csv-master" onClick={() => exportMonthlyCsv(portfolio, activeYm)}>मास्टर + उधारी CSV</button>
            <button type="button" data-testid="btn-csv-cashbook" onClick={() => exportCashbookCsv(portfolio, activeYm)}>कॅशबुक जर्नल CSV</button>
            <button type="button" data-testid="btn-csv-audit" onClick={() => exportAuditCsv(portfolio, activeYm)}>ऑडिट लॉग CSV</button>
          </div>
        </div>
      )}

      <div className="card stack">
        <strong>Legacy Backup Migration Dry-Run (`vyaj-aap` JSON / `.enc.json`)</strong>
        <div className="form-grid">
          <div className="field"><label>जुना .enc.json पासवर्ड (असल्यास)</label><input type="password" value={legacyPass} onChange={e => setLegacyPass(e.target.value)} /></div>
          <div className="field"><label>जुनी JSON / .enc.json फाइल तपासा (फक्त Dry-Run)</label><input type="file" accept=".json" onChange={handleLegacyDryRun} /></div>
        </div>
        {migrationReport && <div className="info-box">{migrationReport}</div>}
      </div>

      <div className="card stack">
        <div className="row" style={{justifyContent: 'space-between'}}>
          <strong>Operating Mode, Theme व सुरक्षा</strong>
          <div className="row">
            <button type="button" onClick={() => onUpdatePrefs({...prefs, theme: prefs.theme === 'dark' ? 'light' : 'dark'})}>
              Theme: {prefs.theme === 'dark' ? 'Dark' : 'Light'}
            </button>
            <button type="button" className="danger" data-testid="btn-lock-now" onClick={onLockNow}>लगेच Lock करा</button>
          </div>
        </div>
        <div className="row">
          {(['simple', 'pro', 'enterprise360'] as OperatingMode[]).map(m => (
            <button
              key={m}
              type="button"
              className={prefs.mode === m ? 'active' : ''}
              onClick={() => onUpdatePrefs({...prefs, mode: m, flagOverrides: {}})}
            >
              {m === 'simple' ? 'Simple' : m === 'pro' ? 'Pro' : 'Ultra 360'}
            </button>
          ))}
        </div>
        <div className="form-grid">
          {flagList.map(([k, label]) => (
            <label key={k} className="row" style={{cursor: 'pointer'}}>
              <input
                type="checkbox"
                style={{width: 'auto'}}
                checked={isFlagEnabled(prefs, k)}
                onChange={e => onUpdatePrefs({...prefs, flagOverrides: {...prefs.flagOverrides, [k]: e.target.checked}})}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <div className="row">
          <button type="button" data-testid="btn-safe-cache-clean" onClick={handleSafeCacheClean}>Safe Cache Clean</button>
          <span className="pill">
            WebAuthn बायोमेट्रिक: {typeof window !== 'undefined' && 'PublicKeyCredential' in window ? 'सपोर्ट उपलब्ध ✓' : 'असमर्थित (PIN सक्रिय)'}
          </span>
        </div>
        <div className="info-box" style={{fontSize: '0.82rem'}}>
          Google Drive / Firebase Demo Sync: OAuth व Spark Demo Rules सत्यापित; थेट सिंक मालकाच्या स्वतंत्र मंजुरीनंतर कार्यान्वित होईल.
        </div>
        <div style={{fontSize: '0.82rem', color: 'var(--muted)'}}>
          कायमस्वरूपी सुरक्षा नियम (बंद करता येत नाहीत): {ALWAYS_ON_GUARDS.join(', ')}
        </div>
      </div>
    </div>
  );
}

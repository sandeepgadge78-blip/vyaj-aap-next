import {useState, type ChangeEvent} from 'react';
import {openArchive} from '@vyaj/backup/browser-archive.mjs';
import {createDriveBackupClient, type DriveFileMeta} from '@vyaj/backup/drive-backup-client.mjs';
import {resolveSyncConflict, type SyncConflictResolution} from '@vyaj/sync/conflict-resolver.mjs';
import {
  DEFAULT_OWNER,
  isFlagEnabled,
  type AppPreferences,
  type FeatureFlagKey,
  type PortfolioView,
  type UnlockedRuntime
} from '../engine.js';
import {currentYmIst} from '../money.js';

export function CloudSyncAndDrivePanel({
  runtime,
  rawLog,
  portfolio,
  prefs,
  onUpdatePrefs,
  onRequestCriticalPin
}: {
  runtime: UnlockedRuntime;
  rawLog: readonly string[];
  portfolio: PortfolioView;
  prefs: AppPreferences;
  onUpdatePrefs: (next: AppPreferences) => void;
  onRequestCriticalPin: (title: string) => Promise<string | null>;
}) {
  const [remoteJson, setRemoteJson] = useState('');
  const [syncPlan, setSyncPlan] = useState<SyncConflictResolution | null>(null);
  const [driveToken, setDriveToken] = useState('');
  const [driveSecret, setDriveSecret] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveFileMeta[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function handleAnalyzeSync() {
    setErr(null); setStatus(null);
    try {
      const remoteLog = remoteJson.trim() ? (JSON.parse(remoteJson) as string[]) : [...rawLog];
      const closedMonths = portfolio.lockedThrough ? [portfolio.lockedThrough] : [];
      const res = resolveSyncConflict({
        localLog: rawLog,
        remoteLog,
        confirmedCount: rawLog.length,
        closedMonths
      });
      setSyncPlan(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Sync विश्लेषण अयशस्वी');
    }
  }

  function handleRemoteFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    void file.text().then(txt => setRemoteJson(txt));
  }

  function buildDriveClient() {
    if (driveToken.trim().length < 10) throw new Error('वैध GIS drive.file Access Token आवश्यक आहे.');
    return createDriveBackupClient({
      getAccessToken: () => driveToken.trim(),
      verifyArchive: async (blob, secret) => {
        const res = await openArchive(blob, secret);
        return {fingerprint: res.fingerprint, ...(res.summary ? {summary: res.summary} : {})};
      }
    });
  }

  async function handleEnsureDriveFolders() {
    setErr(null); setStatus(null); setBusy(true);
    try {
      const client = buildDriveClient();
      const res = await client.ensureBackupFolders();
      const files = await client.listByTier('latest');
      setDriveFiles(files);
      setStatus(`Google Drive बॅकअप फोल्डर सज्ज झाले (Root: ${res.rootId.slice(0, 12)}...).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Drive जोडणी अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestGisToken() {
    setErr(null); setStatus(null);
    const cid = prefs.driveOAuthClientId.trim();
    if (!cid) {
      setErr('कृपया प्रथम Google OAuth Web Client ID प्रविष्ट करा.');
      return;
    }
    try {
      const gWin = window as unknown as {
        google?: {
          accounts?: {
            oauth2?: {
              initTokenClient: (cfg: {
                client_id: string;
                scope: string;
                callback: (resp: {access_token?: string; error?: string}) => void;
              }) => {requestAccessToken: (opts?: {prompt?: string}) => void};
            };
          };
        };
      };
      if (!gWin.google?.accounts?.oauth2) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://accounts.google.com/gsi/client';
          s.async = true;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error('GIS_LOAD_OFFLINE'));
          document.head.appendChild(s);
        });
      }
      const oauth2 = gWin.google?.accounts?.oauth2;
      if (!oauth2) throw new Error('GIS_UNAVAILABLE');
      const tc = oauth2.initTokenClient({
        client_id: cid,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: resp => {
          if (resp.access_token) {
            setDriveToken(resp.access_token);
            setStatus('GIS drive.file Access Token प्राप्त झाले (फक्त या सत्रापुरते मेमरीमध्ये).');
          } else {
            setErr(resp.error ?? 'GIS OAuth रद्द किंवा अयशस्वी');
          }
        }
      });
      tc.requestAccessToken({prompt: 'consent'});
    } catch (e) {
      setErr(e instanceof Error ? `GIS उपलब्ध नाही (${e.message}) — मॅन्युअल Token वापरा किंवा ऑफलाइन Vault वापरा.` : 'GIS त्रुटी');
    }
  }

  async function handleDrivePruneMonth() {
    setErr(null); setStatus(null); setBusy(true);
    try {
      const useSecret = driveSecret.trim();
      if (!/^[0-9a-f]{64}$/.test(useSecret)) throw new Error('Drive Prune पडताळणीसाठी ६४-hex Key आवश्यक आहे.');
      const client = buildDriveClient();
      const ym = currentYmIst();
      const res = await client.pruneDriveMonth({month: ym, secret: useSecret});
      setStatus(`${res.month} Drive Prune पूर्ण (Permanent सुरक्षित: ${res.keptPermanentId.slice(0, 10)}, काढले: ${res.deletedIds.length}).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Drive Prune अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  async function handleDriveUpload() {
    setErr(null); setStatus(null); setBusy(true);
    try {
      const useSecret = driveSecret.trim();
      if (!/^[0-9a-f]{64}$/.test(useSecret)) throw new Error('६४-hex Recovery Key आवश्यक आहे.');
      const plan = await runtime.handle.backup.prepareExport(useSecret);
      const pin = await onRequestCriticalPin('Google Drive Encrypted बॅकअप अपलोडसाठी PIN टाका');
      if (!pin) return;
      const permit = await runtime.authorizeCritical('export', plan.digest, pin);
      const blob = plan.download(permit);
      const hashBuf = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
      const fingerprint = Array.from(hashBuf, b => b.toString(16).padStart(2, '0')).join('');
      const client = buildDriveClient();
      const ym = currentYmIst();
      const uploaded = await client.uploadEncryptedCopy({
        tier: 'manual',
        month: ym,
        fileName: `vyaj-manual-${ym}-${Date.now()}.vyaj`,
        file: blob,
        fingerprint,
        owner: runtime.owner,
        stream: 'ledger'
      });
      setStatus(`Drive वर पक्का अपलोड व Readback पूर्ण: ${uploaded.name} (${uploaded.size} bytes).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Drive अपलोड अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  const pluginModules: [string, FeatureFlagKey | 'core', string][] = [
    ['BigInt Deterministic Finance', 'core', 'कायम सक्रिय'],
    ['Encrypted IndexedDB + Journal', 'core', 'कायम सक्रिय'],
    ['Offline ISO-18004 QR + A4 Reports', 'core', 'सक्रिय'],
    ['Calendar & FY + Guarantor 360', 'core', 'Phase 07 सक्रिय'],
    ['Simulation Mode (What-If Sandbox)', 'simulationMode', isFlagEnabled(prefs, 'simulationMode') ? 'सक्रिय' : 'बंद'],
    ['Analytics · Risk · Search', 'analyticsCharts', isFlagEnabled(prefs, 'analyticsCharts') ? 'सक्रिय' : 'बंद'],
    ['System Guardian & Time Machine', 'systemGuardian', isFlagEnabled(prefs, 'systemGuardian') ? 'सक्रिय' : 'बंद']
  ];

  return (
    <div className="stack" data-testid="sync-drive-panel">
      {err && <div className="error-box">{err}</div>}
      {status && <div className="ok-box">{status}</div>}

      <div className="card stack">
        <strong>१. Firebase Spark Demo & Sync Conflict Resolver (No-LWW)</strong>
        <div className="row" style={{justifyContent: 'space-between'}}>
          <label className="row" style={{cursor: 'pointer'}}>
            <input
              type="checkbox"
              style={{width: 'auto'}}
              checked={prefs.firebaseDemoEnabled}
              onChange={e => onUpdatePrefs({...prefs, firebaseDemoEnabled: e.target.checked})}
            />
            <span>Demo Cloud Metadata Mode (`vyaj-infinity-x-demo` — Spark Free)</span>
          </label>
          <span className="pill ok">Default Deny Rules Active</span>
        </div>
        <div style={{fontSize: 12, color: 'var(--muted)'}}>
          रिमोट लॉग Array (JSON) येथे पेस्ट करा किंवा फाइल निवडा — आर्थिक बदलांत लास्ट-राइट-विन्स न वापरता Prefix व Closed-Month नियम तपासले जातील.
        </div>
        <div className="row">
          <input type="file" accept=".json" onChange={handleRemoteFile} />
          <button type="button" className="primary" data-testid="sync-analyze-btn" onClick={handleAnalyzeSync}>Sync Conflict तपासा</button>
        </div>
        <textarea
          rows={2}
          data-testid="sync-remote-input"
          placeholder='रिक्त ठेवल्यास सध्याचा लॉग Self-Match तपासेल; किंवा ["..."] रिमोट इव्हेंट लॉग पेस्ट करा.'
          value={remoteJson}
          onChange={e => setRemoteJson(e.target.value)}
        />
        {syncPlan && (
          <div className={syncPlan.requiresUserReview ? 'error-box' : 'ok-box'} data-testid="sync-plan-result">
            स्थिती: <strong>{syncPlan.status}</strong> · कृती: <strong>{syncPlan.action}</strong>
            {syncPlan.reason ? ` (${syncPlan.reason})` : ''}
            {syncPlan.pendingToPush ? ` · Push बाकी: ${syncPlan.pendingToPush.length}` : ''}
            {syncPlan.adoptedEvents ? ` · नवीन रिमोट इव्हेंट्स: ${syncPlan.adoptedEvents.length}` : ''}
          </div>
        )}
      </div>

      <div className="card stack">
        <strong>२. Google Drive Encrypted Backup (Zero Client-Secret · `drive.file`)</strong>
        <div className="form-grid">
          <div className="field">
            <label>Google OAuth Web Client ID (फक्त Client ID — Secret नाही)</label>
            <input
              placeholder="123456-abc.apps.googleusercontent.com"
              value={prefs.driveOAuthClientId}
              onChange={e => onUpdatePrefs({...prefs, driveOAuthClientId: e.target.value})}
            />
          </div>
          <div className="field">
            <label>तात्पुरता GIS Bearer Access Token (असल्यास)</label>
            <input type="password" placeholder="ya29...." value={driveToken} onChange={e => setDriveToken(e.target.value)} />
          </div>
          <div className="field">
            <label>६४-Hex Backup Recovery Key (अपलोडसाठी)</label>
            <input placeholder="64 hex..." value={driveSecret} onChange={e => setDriveSecret(e.target.value)} />
          </div>
        </div>
        <div className="row">
          <button type="button" data-testid="btn-gis-token" disabled={busy} onClick={handleRequestGisToken}>GIS OAuth Token मिळवा</button>
          <button type="button" disabled={busy} onClick={handleEnsureDriveFolders}>Drive फोल्डर्स तपासा</button>
          <button type="button" className="primary" disabled={busy} onClick={handleDriveUpload}>Encrypted .vyaj Drive वर अपलोड करा</button>
          <button type="button" data-testid="btn-drive-prune" disabled={busy} onClick={handleDrivePruneMonth}>Drive महिना Prune</button>
        </div>
        {driveFiles.length > 0 && (
          <div className="info-box">
            Latest फोल्डरमधील प्रती: {driveFiles.map(f => f.name).join(', ')}
          </div>
        )}
      </div>

      <div className="card stack" data-testid="plugin-registry-card">
        <strong>३. Adaptive Plugin / Module Registry ({DEFAULT_OWNER})</strong>
        <div className="grid">
          {pluginModules.map(([name, key, state]) => (
            <div key={name} className="info-box" style={{padding: 8}}>
              <div><strong>{name}</strong></div>
              <small style={{color: 'var(--muted)'}}>{key} · {state}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

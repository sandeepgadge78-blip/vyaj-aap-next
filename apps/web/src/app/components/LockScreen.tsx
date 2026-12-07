import {useState, type FormEvent} from 'react';

interface LockScreenProps {
  hasPin: boolean;
  failures: number;
  retryAfterMs: number;
  busy: boolean;
  error: string | null;
  onSetupPin: (pin: string) => Promise<void>;
  onUnlock: (pin: string) => Promise<void>;
}

export function LockScreen({hasPin, failures, retryAfterMs, busy, error, onSetupPin, onUnlock}: LockScreenProps) {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [localErr, setLocalErr] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalErr(null);
    if (!/^\d{6}$/.test(pin)) {
      setLocalErr('कृपया अचूक ६ अंकी PIN टाका.');
      return;
    }
    if (!hasPin) {
      if (pin !== confirmPin) {
        setLocalErr('दोन्ही PIN जुळत नाहीत.');
        return;
      }
      await onSetupPin(pin);
    } else {
      await onUnlock(pin);
    }
    setPin('');
    setConfirmPin('');
  }

  const msg = localErr ?? error;

  return (
    <div className="app-wrap" data-testid="lock-screen">
      <div className="card" style={{maxWidth: 440, margin: '40px auto'}}>
        <div className="row" style={{justifyContent: 'space-between', marginBottom: 8}}>
          <strong>VYAJ INFINITY X</strong>
          <span className="pill ok">Demo Local Vault</span>
        </div>
        <h2 style={{margin: '6px 0 8px'}}>
          {hasPin ? 'अ‍ॅप लॉक उघडा (६ अंकी PIN)' : 'पहिला ६ अंकी सुरक्षा PIN सेट करा'}
        </h2>
        <p style={{color: 'var(--muted)', fontSize: '0.88rem', marginTop: 0}}>
          {hasPin
            ? 'तुमचा Encrypted IndexedDB हिशोब उघडण्यासाठी ६ अंकी PIN टाका.'
            : 'हा Demo PIN PBKDF2-SHA256 (600,000 iterations) ने सुरक्षित होतो. ५ चुकीच्या प्रयत्नांनंतर ३० सेकंद लॉक होतो.'}
        </p>

        {msg && <div className="error-box" data-testid="lock-error" style={{marginBottom: 12}}>{msg}</div>}
        {retryAfterMs > 0 && (
          <div className="info-box" style={{marginBottom: 12}}>
            तात्पुरते लॉक: कृपया {Math.ceil(retryAfterMs / 1000)} सेकंद थांबा.
          </div>
        )}
        {failures > 0 && retryAfterMs === 0 && (
          <p style={{color: 'var(--warn)', fontSize: '0.84rem'}}>चुकीचे प्रयत्न: {failures}/5</p>
        )}

        <form onSubmit={handleSubmit} className="stack">
          <div className="field">
            <label htmlFor="pin-input">६ अंकी PIN</label>
            <input
              id="pin-input"
              data-testid="pin-input"
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pin}
              onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              autoFocus
            />
          </div>
          {!hasPin && (
            <div className="field">
              <label htmlFor="pin-confirm">PIN पुन्हा टाका</label>
              <input
                id="pin-confirm"
                data-testid="pin-confirm"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={confirmPin}
                onChange={e => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
              />
            </div>
          )}
          <button type="submit" className="primary" data-testid="pin-submit" disabled={busy || retryAfterMs > 0}>
            {busy ? 'पडताळणी सुरू आहे...' : hasPin ? 'अनलॉक करा' : 'PIN सेट करा आणि सुरू करा'}
          </button>
        </form>
      </div>
    </div>
  );
}

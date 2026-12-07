import {useState, type ChangeEvent} from 'react';
import {type FinancialEvent} from '@vyaj/finance/unified.js';
import {
  allocateDuesFifo,
  DEFAULT_OWNER,
  type AppPreferences,
  type LoanSummary,
  type PortfolioView
} from '../engine.js';
import {
  formatInr,
  matchesMarathiSearch,
  normalizeMarathiDigits,
  parseRupeesStrict,
  safeId,
  todayIst
} from '../money.js';
import {computeCustomerRisk} from './AnalyticsRiskSearch';

const WA_SENT_KEY = `vyaj_next_wa_recovery_sent_v1:${DEFAULT_OWNER}`;
const REM_CONFIG_KEY = `vyaj_next_reminder_cfg_v1:${DEFAULT_OWNER}`;

export interface ParsedPaymentDraft {
  source: 'voice' | 'sms' | 'ocr';
  rawText: string;
  loanId: string;
  amountStr: string;
  medium: 'cash' | 'upi' | 'bank';
  note: string;
}

export function parsePaymentUtterance(
  rawText: string,
  loans: readonly LoanSummary[],
  source: 'voice' | 'sms' | 'ocr'
): ParsedPaymentDraft {
  const norm = normalizeMarathiDigits(rawText);
  const amountMatches = norm.match(/(?:rs\.?|inr|₹|\b)(\d[\d,]*(?:\.\d{1,2})?)/gi) ?? [];
  let amountStr = '';
  for (const m of amountMatches) {
    const num = m.replace(/[^\d.]/g, '');
    if (Number(num) > 0 && num.length <= 10) {
      amountStr = num;
      break;
    }
  }
  const lower = norm.toLowerCase();
  const medium: 'cash' | 'upi' | 'bank' =
    /\b(upi|gpay|phonepe|paytm|यूपीआय|गुगल पे|फोनपे)\b/i.test(lower)
      ? 'upi'
      : /\b(bank|neft|imps|rtgs|बँक|खाते)\b/i.test(lower)
        ? 'bank'
        : 'cash';

  const words = norm.split(/[\s,.:;-]+/).filter(w => w.length >= 2 && !/^\d+$/.test(w));
  let matchedLoan = loans.find(l => !l.meta.closed && words.some(w => matchesMarathiSearch(w, [l.meta.name, l.meta.mobile, l.id])));
  if (!matchedLoan) matchedLoan = loans.find(l => !l.meta.closed);

  return {
    source,
    rawText,
    loanId: matchedLoan?.id ?? '',
    amountStr,
    medium,
    note: source === 'voice' ? 'मराठी आवाज नोंद' : source === 'sms' ? 'बँक/UPI SMS नोंद' : 'पावती स्कॅन नोंद'
  };
}

function loadSentToday(): Record<string, number> {
  try {
    const parsed = JSON.parse(localStorage.getItem(WA_SENT_KEY) || '{}') as {date?: string; items?: Record<string, number>};
    return parsed.date === todayIst() && parsed.items ? parsed.items : {};
  } catch {
    return {};
  }
}

function saveSentToday(items: Record<string, number>) {
  localStorage.setItem(WA_SENT_KEY, JSON.stringify({date: todayIst(), items}));
}

export interface ReminderSettings {
  slot10: boolean;
  slot16: boolean;
  slot18: boolean;
  daysBefore3: boolean;
  daysBefore1: boolean;
  dayOfPromise: boolean;
}

function loadReminderCfg(): ReminderSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(REM_CONFIG_KEY) || 'null') as Partial<ReminderSettings> | null;
    return {
      slot10: raw?.slot10 ?? true,
      slot16: raw?.slot16 ?? true,
      slot18: raw?.slot18 ?? true,
      daysBefore3: raw?.daysBefore3 ?? true,
      daysBefore1: raw?.daysBefore1 ?? true,
      dayOfPromise: raw?.dayOfPromise ?? true
    };
  } catch {
    return {slot10: true, slot16: true, slot18: true, daysBefore3: true, daysBefore1: true, dayOfPromise: true};
  }
}

export function SmartToolsScreen({
  portfolio,
  activeYm,
  hideAmounts,
  onCommit,
  onOpenCustomer
}: {
  portfolio: PortfolioView;
  activeYm: string;
  hideAmounts: boolean;
  onCommit: (events: readonly FinancialEvent[]) => Promise<void>;
  onOpenCustomer: (id: string) => void;
}) {
  const [voiceInput, setVoiceInput] = useState('');
  const [smsInput, setSmsInput] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [ocrImgName, setOcrImgName] = useState('');
  const [ocrPreview, setOcrPreview] = useState('');
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState<ParsedPaymentDraft | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeLoans = portfolio.loans.filter(l => !l.meta.closed);

  function startBrowserVoice() {
    setErr(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Rec) {
      setErr('ब्राउझर माइक (SpeechRecognition) उपलब्ध नाही — खाली मजकूर लिहून "मसुदा तयार करा" दाबा.');
      return;
    }
    try {
      const rec = new Rec();
      rec.lang = 'mr-IN';
      setListening(true);
      rec.onresult = ev => {
        const text = ev.results[0]?.[0]?.transcript ?? '';
        setVoiceInput(text);
        if (text) setDraft(parsePaymentUtterance(text, activeLoans, 'voice'));
      };
      rec.onerror = () => setErr('आवाज ओळखता आला नाही.');
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
      setErr('आवाज रेकॉर्डिंग सुरू होऊ शकले नाही.');
    }
  }

  function handleOcrFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrImgName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setOcrPreview(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function confirmDraftCommit() {
    if (!draft) return;
    setErr(null); setMsg(null); setBusy(true);
    try {
      const loan = activeLoans.find(l => l.id === draft.loanId);
      if (!loan) throw new Error('वैध सक्रिय ग्राहक निवडा');
      const amtP = parseRupeesStrict(draft.amountStr);
      if (amtP <= 0n) throw new RangeError('रक्कम शून्यापेक्षा जास्त हवी');
      const d = todayIst();
      const alloc = allocateDuesFifo(loan.duesByMonth, activeYm, amtP);
      const id = safeId('smt');
      await onCommit([{
        id,
        date: d,
        kind: 'collect',
        loan: loan.id,
        effectiveMonth: null,
        command: {
          id,
          date: d,
          kind: 'payment',
          amount: amtP,
          medium: draft.medium,
          split: {dues: alloc.dues, principal: 0n},
          advance: alloc.remaining
        }
      }]);
      setMsg(`${loan.meta.name} यांची ${formatInr(amtP, hideAmounts)} वसुली यशस्वीपणे जमा झाली (${draft.note}).`);
      setDraft(null);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'जमा करणे अयशस्वी');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="smart-tools-screen">
      {err && <div className="error-box">{err}</div>}
      {msg && <div className="ok-box" data-testid="smart-commit-msg">{msg}</div>}

      <div className="card stack">
        <strong>१. मराठी आवाज / जलद वाक्य नोंद (Strict २-Step Confirm)</strong>
        <div className="row">
          <input
            data-testid="voice-text-input"
            style={{flex: 1}}
            placeholder='उदा. "रमेश ५०० रुपये UPI जमा"'
            value={voiceInput}
            onChange={e => setVoiceInput(e.target.value)}
          />
          <button type="button" onClick={startBrowserVoice} disabled={listening}>
            {listening ? 'ऐकत आहे...' : '🎙️ माइक'}
          </button>
          <button
            type="button"
            className="primary"
            data-testid="voice-parse-btn"
            onClick={() => setDraft(parsePaymentUtterance(voiceInput, activeLoans, 'voice'))}
          >
            मसुदा तयार करा
          </button>
        </div>
      </div>

      <div className="card stack">
        <strong>२. बँक SMS / UPI पेमेंट पार्सर</strong>
        <textarea
          rows={2}
          data-testid="sms-text-input"
          placeholder='उदा. "Credited INR 1200.00 via UPI Ref 1234 from Ramesh"'
          value={smsInput}
          onChange={e => setSmsInput(e.target.value)}
        />
        <div className="row">
          <button
            type="button"
            className="primary"
            data-testid="sms-parse-btn"
            onClick={() => setDraft(parsePaymentUtterance(smsInput, activeLoans, 'sms'))}
          >
            SMS तपासा (२-Step मसुदा)
          </button>
        </div>
      </div>

      <div className="card stack">
        <strong>३. ऑफलाइन पावती फोटो / OCR नोट पार्सर</strong>
        <div className="row">
          <input type="file" accept="image/*" onChange={handleOcrFile} />
          {ocrImgName && <small style={{color: 'var(--muted)'}}>{ocrImgName}</small>}
        </div>
        {ocrPreview && (
          <img src={ocrPreview} alt="पावती प्रीव्ह्यू" style={{maxHeight: 160, borderRadius: 8, objectFit: 'contain'}} />
        )}
        <textarea
          rows={2}
          placeholder="पावतीवरील मजकूर / रक्कम व नाव येथे पेस्ट करा..."
          value={ocrText}
          onChange={e => setOcrText(e.target.value)}
        />
        <div className="row">
          <button
            type="button"
            onClick={() => setDraft(parsePaymentUtterance(ocrText, activeLoans, 'ocr'))}
          >
            पावती मसुदा तयार करा
          </button>
        </div>
      </div>

      {draft && (
        <div className="card stack" style={{borderColor: 'var(--accent)'}} data-testid="smart-confirm-box">
          <strong>पायरी २: पक्की पडताळणी (Confirm करण्यापूर्वी तपासा)</strong>
          <div style={{fontSize: 12, color: 'var(--muted)'}}>मूळ मजकूर: {draft.rawText || '(रिकामे)'}</div>
          <div className="form-grid">
            <div className="field">
              <label>ग्राहक निवडा</label>
              <select
                data-testid="smart-draft-loan"
                value={draft.loanId}
                onChange={e => setDraft({...draft, loanId: e.target.value})}
              >
                <option value="">-- ग्राहक निवडा --</option>
                {activeLoans.map(l => (
                  <option key={l.id} value={l.id}>{l.meta.name} (बाकी {formatInr(l.due, hideAmounts)})</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>रक्कम (₹)</label>
              <input
                data-testid="smart-draft-amount"
                value={draft.amountStr}
                onChange={e => setDraft({...draft, amountStr: e.target.value})}
              />
            </div>
            <div className="field">
              <label>माध्यम</label>
              <select value={draft.medium} onChange={e => setDraft({...draft, medium: e.target.value as 'cash' | 'upi' | 'bank'})}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank">Bank</option>
              </select>
            </div>
          </div>
          <div className="row">
            <button type="button" className="success" data-testid="smart-draft-confirm" disabled={busy} onClick={confirmDraftCommit}>
              ✓ पक्के जमा करा
            </button>
            <button type="button" onClick={() => setDraft(null)}>रद्द करा</button>
            {draft.loanId && (
              <button type="button" onClick={() => onOpenCustomer(draft.loanId)}>ग्राहक कार्ड पहा</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function RecoveryQueueScreen({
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
  const [tab, setTab] = useState<'vyaj' | 'udhaari' | 'schedule'>('vyaj');
  const [hideSent, setHideSent] = useState(false);
  const [sentMap, setSentMap] = useState<Record<string, number>>(() => loadSentToday());
  const [remCfg, setRemCfg] = useState<ReminderSettings>(() => loadReminderCfg());
  const todayIso = todayIst();

  function cleanMobile(m: string): string {
    const digits = m.replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : '';
  }

  const vyajQueue = portfolio.loans
    .filter(l => !l.meta.closed && l.due > 0n)
    .map(l => {
      const pendingDates = l.meta.promises.filter(p => p.status === 'pending').map(p => p.date);
      const risk = computeCustomerRisk(l, activeYm, todayIso);
      let rank = 5;
      let tag = 'चालू थकबाकी';
      if (pendingDates.includes(todayIso)) {
        rank = 1;
        tag = 'आजचा वायदा';
      } else if (pendingDates.some(d => d < todayIso)) {
        rank = 2;
        tag = 'थकीत वायदा';
      } else if (risk.level === 'high') {
        rank = 3;
        tag = 'जास्त जोखीम';
      } else if (l.duesByMonth.some(d => d.month < activeYm && d.due > 0n)) {
        rank = 4;
        tag = 'मागील बाकी';
      }
      const key = `b_${l.id}`;
      const mobile = cleanMobile(l.meta.mobile);
      const msgText = [
        `नमस्कार ${l.meta.name},`,
        `${activeYm} पर्यंतचे एकूण देय व्याज/बाकी ${formatInr(l.due, false)} आहे.`,
        prefs.upiId ? `UPI ID: ${prefs.upiId}` : '',
        `कृपया वेळेवर जमा करावे. — ${prefs.bizName}`
      ].filter(Boolean).join('\n');
      return {key, id: l.id, name: l.meta.name, mobile, amount: l.due, rank, tag, msgText, sentAt: sentMap[key] || 0};
    })
    .sort((a, b) => a.rank - b.rank || (b.amount > a.amount ? 1 : -1));

  const udQueue = portfolio.udhaari
    .filter(u => u.status !== 'paid' && u.status !== 'converted' && u.outstanding > 0n)
    .map(u => {
      const key = `u_${u.id}`;
      const isDue = Boolean(u.promiseDate && u.promiseDate <= todayIso);
      const mobile = cleanMobile(u.mobile);
      const msgText = [
        `नमस्कार ${u.name},`,
        `${u.date} रोजी दिलेली उधारी ${formatInr(u.outstanding, false)} येणे बाकी आहे.`,
        prefs.upiId ? `UPI ID: ${prefs.upiId}` : '',
        `कृपया वेळेवर परत करावी. — ${prefs.bizName}`
      ].filter(Boolean).join('\n');
      return {key, id: u.id, name: u.name, mobile, amount: u.outstanding, rank: isDue ? 1 : 2, tag: isDue ? 'उधारी वायदा' : 'येणे बाकी', msgText, sentAt: sentMap[key] || 0};
    })
    .sort((a, b) => a.rank - b.rank || (b.amount > a.amount ? 1 : -1));

  const activeList = tab === 'vyaj' ? vyajQueue : udQueue;
  const visible = hideSent ? activeList.filter(i => !i.sentAt) : activeList;

  function markWaSent(key: string, mobile: string, text: string) {
    const next = {...sentMap, [key]: Date.now()};
    setSentMap(next);
    saveSentToday(next);
    if (mobile && typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
  }

  function updateRem(patch: Partial<ReminderSettings>) {
    const next = {...remCfg, ...patch};
    setRemCfg(next);
    localStorage.setItem(REM_CONFIG_KEY, JSON.stringify(next));
  }

  return (
    <div className="stack" data-testid="recovery-queue-screen">
      <div className="row" style={{justifyContent: 'space-between'}}>
        <div className="tabs">
          <button type="button" className={tab === 'vyaj' ? 'active' : ''} onClick={() => setTab('vyaj')}>व्याज वसुली ({vyajQueue.length})</button>
          <button type="button" className={tab === 'udhaari' ? 'active' : ''} onClick={() => setTab('udhaari')}>उधारी वसुली ({udQueue.length})</button>
          <button type="button" className={tab === 'schedule' ? 'active' : ''} onClick={() => setTab('schedule')}>१०/४/६ व ३/१/० वेळापत्रक</button>
        </div>
        {tab !== 'schedule' && (
          <div className="row">
            <label className="row" style={{fontSize: 12}}>
              <input type="checkbox" checked={hideSent} onChange={e => setHideSent(e.target.checked)} />
              पाठवलेले लपवा
            </label>
            <button type="button" onClick={() => {setSentMap({}); saveSentToday({});}}>आजचा Cooldown रीसेट</button>
          </div>
        )}
      </div>

      {tab === 'schedule' ? (
        <div className="card stack">
          <strong>स्मार्ट स्मरणपत्र वेळापत्रक (१०:०० / १६:०० / १८:०० IST व ३ / १ / ० दिवस)</strong>
          <div style={{fontSize: 12, color: 'var(--muted)'}}>
            स्वयंचलित बाह्य संदेश संमतीशिवाय पाठवले जात नाहीत; फक्त वेळापत्रक अलर्ट आणि मॅन्युअल WhatsApp बटनासाठी वापरले जाते.
          </div>
          <div className="form-grid">
            <label className="row"><input type="checkbox" checked={remCfg.slot10} onChange={e => updateRem({slot10: e.target.checked})} /> सकाळी १०:०० IST अलर्ट</label>
            <label className="row"><input type="checkbox" checked={remCfg.slot16} onChange={e => updateRem({slot16: e.target.checked})} /> दुपारी ४:०० IST अलर्ट</label>
            <label className="row"><input type="checkbox" checked={remCfg.slot18} onChange={e => updateRem({slot18: e.target.checked})} /> संध्याकाळी ६:०० IST अलर्ट</label>
            <label className="row"><input type="checkbox" checked={remCfg.daysBefore3} onChange={e => updateRem({daysBefore3: e.target.checked})} /> वायद्याआधी ३ दिवस</label>
            <label className="row"><input type="checkbox" checked={remCfg.daysBefore1} onChange={e => updateRem({daysBefore1: e.target.checked})} /> वायद्याआधी १ दिवस</label>
            <label className="row"><input type="checkbox" checked={remCfg.dayOfPromise} onChange={e => updateRem({dayOfPromise: e.target.checked})} /> वायद्याच्या दिवशी (० दिवस)</label>
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="info-box">या यादीत सध्या थकबाकीदार नाहीत.</div>
      ) : (
        visible.map(item => {
          const waHref = item.mobile
            ? `https://wa.me/91${item.mobile}?text=${encodeURIComponent(item.msgText)}`
            : `https://wa.me/?text=${encodeURIComponent(item.msgText)}`;
          return (
            <div key={item.key} className="list-item" data-testid={`rq-item-${item.id}`}>
              <div>
                <div className="row">
                  <strong>{item.name}</strong>
                  <span className="badge">{item.tag}</span>
                  {item.sentAt > 0 && <span className="badge" style={{borderColor: 'var(--ok)', color: 'var(--ok)'}}>✓ आज पाठवले</span>}
                </div>
                <div style={{fontSize: 12, color: 'var(--muted)'}}>
                  {item.mobile ? `मोबाईल: ${item.mobile}` : 'मोबाईल क्रमांक नाही'} · देय: {formatInr(item.amount, hideAmounts)}
                </div>
              </div>
              <div className="row">
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  data-testid={`rq-send-${item.id}`}
                  onClick={() => markWaSent(item.key, item.mobile, item.msgText)}
                >
                  <button type="button" className="primary">{item.sentAt ? 'पुन्हा WhatsApp' : 'WhatsApp पाठवा'}</button>
                </a>
                {tab === 'vyaj' && <button type="button" onClick={() => onOpenCustomer(item.id)}>कार्ड</button>}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

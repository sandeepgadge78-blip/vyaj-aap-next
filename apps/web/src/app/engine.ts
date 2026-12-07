import {AppLockController, type CriticalAction} from '@vyaj/security/app-lock.mjs';
import {openWebFinancialService, type WebFinancialHandle} from '@vyaj/data/web-financial-service.mjs';
import {UnifiedLedger, type FinancialEvent} from '@vyaj/finance/unified.js';
import type {Terms} from '@vyaj/finance/terms.js';
import {type Entry} from '@vyaj/finance/core.js';

export type OperatingMode = 'simple' | 'pro' | 'enterprise360';

export type FeatureFlagKey =
  | 'udhaari'
  | 'monthActivity'
  | 'interestPreview'
  | 'emiCalculator'
  | 'financialAudit'
  | 'systemInfo'
  | 'cashbook'
  | 'bankingV16Controls'
  | 'analyticsCharts'
  | 'systemGuardian'
  | 'versionCompare'
  | 'voiceAndOcr'
  | 'timeMachine'
  | 'simulationMode';

export const ALWAYS_ON_GUARDS = [
  'securityPinAndAuth',
  'financialValidation',
  'duplicateProtection',
  'backupAndAudit'
] as const;

export const MODE_DEFAULTS: Record<OperatingMode, Record<FeatureFlagKey, boolean>> = {
  simple: {
    udhaari: true, monthActivity: true, interestPreview: true, emiCalculator: true,
    financialAudit: true, systemInfo: true, cashbook: false, bankingV16Controls: false,
    analyticsCharts: false, systemGuardian: false, versionCompare: false, voiceAndOcr: false,
    timeMachine: false, simulationMode: false
  },
  pro: {
    udhaari: true, monthActivity: true, interestPreview: true, emiCalculator: true,
    financialAudit: true, systemInfo: true, cashbook: true, bankingV16Controls: true,
    analyticsCharts: true, systemGuardian: true, versionCompare: true, voiceAndOcr: true,
    timeMachine: false, simulationMode: false
  },
  enterprise360: {
    udhaari: true, monthActivity: true, interestPreview: true, emiCalculator: true,
    financialAudit: true, systemInfo: true, cashbook: true, bankingV16Controls: true,
    analyticsCharts: true, systemGuardian: true, versionCompare: true, voiceAndOcr: true,
    timeMachine: true, simulationMode: true
  }
};

export interface PromiseItem {
  id: string;
  date: string;
  amountPaise: string;
  note: string;
  status: 'pending' | 'done';
}

export interface CustomerProfileMeta {
  id: string;
  name: string;
  mobile: string;
  guarantor: string;
  jobType: 'govt' | 'private' | 'business' | 'other';
  department: string;
  note: string;
  closed: boolean;
  promises: PromiseItem[];
}

export interface AppPreferences {
  mode: OperatingMode;
  flagOverrides: Partial<Record<FeatureFlagKey, boolean>>;
  hideAmounts: boolean;
  theme: 'dark' | 'light';
  bizName: string;
  ownerName: string;
  upiId: string;
}

export interface LoanHistoryEntry {
  id: string;
  date: string;
  kind: string;
  label: string;
  amountPaise: bigint;
  principalDelta: bigint;
}

export interface LoanSummary {
  id: string;
  startDate: string;
  startYm: string;
  actualPrincipal: bigint;
  wallet: bigint;
  due: bigint;
  duesByMonth: readonly {month: string; due: bigint}[];
  monthPrincipal: bigint;
  monthInterest: bigint;
  monthBase: bigint;
  monthLocked: boolean;
  terms: Terms;
  assessed: boolean;
  compoundEnabled: boolean;
  events: readonly LoanHistoryEntry[];
  meta: CustomerProfileMeta;
}

export interface UdhaariSummary {
  id: string;
  name: string;
  mobile: string;
  date: string;
  original: bigint;
  given: bigint;
  repaid: bigint;
  outstanding: bigint;
  status: 'pending' | 'partial' | 'paid' | 'converted';
}

export interface PortfolioView {
  revision: bigint;
  anchor: string;
  loans: LoanSummary[];
  udhaari: UdhaariSummary[];
  entries: readonly Entry[];
  reversibleManualIds: readonly string[];
  lockedThrough: string | null;
  cashBalance: bigint;
  bankBalance: bigint;
  netLiquid: bigint;
  interestIncome: bigint;
  capitalBalance: bigint;
  expenseBalance: bigint;
  totalPrincipal: bigint;
  totalDue: bigint;
  totalWallet: bigint;
  totalUdhaariOutstanding: bigint;
}

const DB_META = 'vyaj-app-meta-v1';
const STORAGE_PIN_PREFIX = 'vyaj_next_pin_v1:';
const STORAGE_PREFS_PREFIX = 'vyaj_next_prefs_v1:';
const STORAGE_CUSTOMERS_PREFIX = 'vyaj_next_customers_v1:';
const STORAGE_UDHAARI_META_PREFIX = 'vyaj_next_udhaari_meta_v1:';

export const DEFAULT_OWNER = 'demo-owner';
export const DEFAULT_DB_NAME = 'vyaj-demo-next-v1';
export const DEFAULT_STREAM = 'ledger';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function derivePinHash(pin: string, salt: Uint8Array): Promise<string> {
  const bytes = new TextEncoder().encode(pin);
  try {
    const key = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveBits']);
    const saltBuf = new Uint8Array(salt).buffer;
    const bits = await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: saltBuf, iterations: 600000}, key, 256);
    return toHex(new Uint8Array(bits));
  } finally {
    bytes.fill(0);
  }
}

export function hasConfiguredPin(owner = DEFAULT_OWNER): boolean {
  return localStorage.getItem(STORAGE_PIN_PREFIX + owner) !== null;
}

export async function configurePin(pin: string, owner = DEFAULT_OWNER): Promise<void> {
  if (!/^\d{6}$/.test(pin)) throw new RangeError('PIN_FORMAT');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePinHash(pin, salt);
  localStorage.setItem(STORAGE_PIN_PREFIX + owner, JSON.stringify({v: 1, salt: toHex(salt), hash}));
}

export async function verifyStoredPin(pin: string, owner = DEFAULT_OWNER): Promise<boolean> {
  if (!/^\d{6}$/.test(pin)) return false;
  const raw = localStorage.getItem(STORAGE_PIN_PREFIX + owner);
  if (!raw) return false;
  const parsed = JSON.parse(raw) as {v?: number; salt?: string; hash?: string};
  if (parsed?.v !== 1 || typeof parsed.salt !== 'string' || typeof parsed.hash !== 'string') return false;
  const actual = await derivePinHash(pin, fromHex(parsed.salt));
  if (actual.length !== parsed.hash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ parsed.hash.charCodeAt(i);
  return diff === 0;
}

function openMetaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_META, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('keys')) req.result.createObjectStore('keys');
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

export async function getOrCreateLocalLedgerKey(owner = DEFAULT_OWNER): Promise<CryptoKey> {
  const db = await openMetaDb();
  try {
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction('keys', 'readonly');
      const r = tx.objectStore('keys').get(owner);
      r.onsuccess = () => resolve(r.result as CryptoKey | undefined);
      r.onerror = () => reject(r.error);
    });
    if (existing instanceof CryptoKey) return existing;
    const created = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite');
      tx.objectStore('keys').put(created, owner);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('KEY_STORE_ABORT'));
    });
    return created;
  } finally {
    db.close();
  }
}

export async function saveRestoredLedgerKey(key: CryptoKey, owner = DEFAULT_OWNER): Promise<void> {
  const db = await openMetaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite');
      tx.objectStore('keys').put(key, owner);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('KEY_STORE_ABORT'));
    });
  } finally {
    db.close();
  }
}

export function loadPreferences(owner = DEFAULT_OWNER): AppPreferences {
  const defaults: AppPreferences = {
    mode: 'enterprise360',
    flagOverrides: {},
    hideAmounts: false,
    theme: 'dark',
    bizName: 'व्याज इन्फिनिटी X (Demo)',
    ownerName: 'मालक',
    upiId: ''
  };
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_PREFIX + owner);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      ...defaults,
      ...parsed,
      mode: parsed.mode === 'simple' || parsed.mode === 'pro' || parsed.mode === 'enterprise360' ? parsed.mode : 'enterprise360',
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      flagOverrides: parsed.flagOverrides && typeof parsed.flagOverrides === 'object' ? parsed.flagOverrides : {}
    };
  } catch {
    return defaults;
  }
}

export function savePreferences(prefs: AppPreferences, owner = DEFAULT_OWNER): void {
  localStorage.setItem(STORAGE_PREFS_PREFIX + owner, JSON.stringify(prefs));
}

export function isFlagEnabled(prefs: AppPreferences, key: FeatureFlagKey): boolean {
  if (Object.hasOwn(prefs.flagOverrides, key)) return Boolean(prefs.flagOverrides[key]);
  return MODE_DEFAULTS[prefs.mode][key];
}

export function loadCustomerMetaMap(owner = DEFAULT_OWNER): Record<string, CustomerProfileMeta> {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOMERS_PREFIX + owner);
    return raw ? (JSON.parse(raw) as Record<string, CustomerProfileMeta>) : {};
  } catch {
    return {};
  }
}

export function saveCustomerMetaMap(map: Record<string, CustomerProfileMeta>, owner = DEFAULT_OWNER): void {
  localStorage.setItem(STORAGE_CUSTOMERS_PREFIX + owner, JSON.stringify(map));
}

export function loadUdhaariMetaMap(owner = DEFAULT_OWNER): Record<string, {name: string; mobile: string}> {
  try {
    const raw = localStorage.getItem(STORAGE_UDHAARI_META_PREFIX + owner);
    return raw ? (JSON.parse(raw) as Record<string, {name: string; mobile: string}>) : {};
  } catch {
    return {};
  }
}

export function saveUdhaariMetaMap(map: Record<string, {name: string; mobile: string}>, owner = DEFAULT_OWNER): void {
  localStorage.setItem(STORAGE_UDHAARI_META_PREFIX + owner, JSON.stringify(map));
}

function parseWire(wire: string): Record<string, unknown> {
  return JSON.parse(wire, (_k, x: unknown) => {
    if (x !== null && typeof x === 'object' && Object.hasOwn(x, '$bigint')) {
      return BigInt((x as {$bigint: string}).$bigint);
    }
    return x;
  }) as Record<string, unknown>;
}

export function allocateDuesFifo(
  duesByMonth: readonly {month: string; due: bigint}[],
  upToYm: string,
  budgetPaise: bigint
): {dues: {month: string; amount: bigint}[]; allocated: bigint; remaining: bigint} {
  let rem = budgetPaise;
  const dues: {month: string; amount: bigint}[] = [];
  let allocated = 0n;
  for (const item of duesByMonth) {
    if (rem <= 0n) break;
    if (item.month > upToYm || item.due <= 0n) continue;
    const take = rem <= item.due ? rem : item.due;
    dues.push({month: item.month, amount: take});
    allocated += take;
    rem -= take;
  }
  return {dues, allocated, remaining: rem};
}

export function derivePortfolio(
  log: readonly string[],
  revision: bigint,
  anchor: string,
  activeYm: string,
  customerMeta: Record<string, CustomerProfileMeta>,
  udhaariMeta: Record<string, {name: string; mobile: string}>
): PortfolioView {
  const ledger = UnifiedLedger.restore(log);
  const loanMeta = new Map<string, {startDate: string; startYm: string; assessed: Set<string>; compoundEnabled: boolean; events: LoanHistoryEntry[]}>();
  const udMeta = new Map<string, {date: string}>();
  const manualIds = new Set<string>();
  const reversedIds = new Set<string>();
  let lockedThrough: string | null = null;

  for (const wire of log) {
    const ev = parseWire(wire);
    const kind = String(ev.kind);
    const evId = String(ev.id);
    const evDate = String(ev.date);
    if (kind === 'open-loan') {
      const id = String(ev.loan);
      const prin = typeof ev.principal === 'bigint' ? ev.principal : 0n;
      loanMeta.set(id, {
        startDate: evDate,
        startYm: evDate.slice(0, 7),
        assessed: new Set(),
        compoundEnabled: Boolean(ev.compoundEnabled),
        events: [{id: evId, date: evDate, kind, label: 'खाते उघडले (Disburse)', amountPaise: prin, principalDelta: prin}]
      });
    } else if (kind === 'convert-udhaari') {
      const id = String(ev.loan);
      const uId = String(ev.udhaari);
      const uView = ledger.udhaari(uId);
      const amt = uView?.converted ?? 0n;
      loanMeta.set(id, {
        startDate: evDate,
        startYm: evDate.slice(0, 7),
        assessed: new Set(),
        compoundEnabled: Boolean(ev.compoundEnabled),
        events: [{id: evId, date: evDate, kind, label: 'उधारीतून वर्ग (Converted)', amountPaise: amt, principalDelta: amt}]
      });
    } else if (kind === 'assess') {
      const id = String(ev.loan);
      const ym = evDate.slice(0, 7);
      const info = loanMeta.get(id);
      if (info) {
        info.assessed.add(ym);
        const mv = ledger.loan(id, ym);
        info.events.push({id: evId, date: evDate, kind, label: `${ym} व्याज आकारले`, amountPaise: mv.month.interest, principalDelta: 0n});
      }
    } else if (kind === 'terms') {
      const id = String(ev.loan);
      loanMeta.get(id)?.events.push({id: evId, date: evDate, kind, label: `${String(ev.effectiveMonth)} दर बदल`, amountPaise: 0n, principalDelta: 0n});
    } else if (kind === 'collect') {
      const id = String(ev.loan);
      const cmd = ev.command as {kind: string; amount?: bigint; medium?: string; split?: {principal: bigint}};
      const info = loanMeta.get(id);
      if (info) {
        if (cmd.kind === 'disburse') {
          const amt = cmd.amount ?? 0n;
          info.events.push({id: evId, date: evDate, kind, label: `अतिरिक्त मुद्दल (${cmd.medium ?? 'cash'})`, amountPaise: amt, principalDelta: amt});
        } else if (cmd.kind === 'payment') {
          const amt = cmd.amount ?? 0n;
          const pDelta = -(cmd.split?.principal ?? 0n);
          info.events.push({id: evId, date: evDate, kind, label: `वसुली जमा (${cmd.medium ?? 'cash'})`, amountPaise: amt, principalDelta: pDelta});
        } else if (cmd.kind === 'apply') {
          const amt = cmd.amount ?? 0n;
          const pDelta = -(cmd.split?.principal ?? 0n);
          info.events.push({id: evId, date: evDate, kind, label: 'वॉलेटमधून जमा (Apply)', amountPaise: amt, principalDelta: pDelta});
        } else if (cmd.kind === 'refund') {
          const amt = cmd.amount ?? 0n;
          info.events.push({id: evId, date: evDate, kind, label: `वॉलेट परत (${cmd.medium ?? 'cash'})`, amountPaise: amt, principalDelta: 0n});
        } else if (cmd.kind === 'compound') {
          info.events.push({id: evId, date: evDate, kind, label: 'चक्रवाढ मुद्दल (Compound)', amountPaise: 0n, principalDelta: 1n});
        }
      }
    } else if (kind === 'udhaari') {
      const cmd = ev.command as {kind: string; account: string; date: string};
      if (cmd.kind === 'open') udMeta.set(cmd.account, {date: cmd.date});
    } else if (kind === 'manual') {
      manualIds.add(evId);
    } else if (kind === 'reverse-manual') {
      reversedIds.add(String(ev.target));
    } else if (kind === 'lock') {
      lockedThrough = String(ev.through);
    }
  }

  const loans: LoanSummary[] = [];
  let totalPrincipal = 0n, totalDue = 0n, totalWallet = 0n;
  for (const [id, info] of loanMeta) {
    const view = ledger.loan(id, activeYm);
    const duesByMonth = ledger.loanDues(id);
    const meta = customerMeta[id] ?? {
      id, name: id, mobile: '', guarantor: '', jobType: 'other', department: '', note: '', closed: false, promises: []
    };
    loans.push({
      id,
      startDate: info.startDate,
      startYm: info.startYm,
      actualPrincipal: view.actualPrincipal,
      wallet: view.wallet,
      due: view.due,
      duesByMonth,
      monthPrincipal: view.month.principal,
      monthInterest: view.month.interest,
      monthBase: view.month.base,
      monthLocked: view.month.locked,
      terms: view.month.terms,
      assessed: info.assessed.has(activeYm),
      compoundEnabled: info.compoundEnabled,
      events: info.events,
      meta
    });
    if (!meta.closed) {
      totalPrincipal += view.actualPrincipal;
      totalDue += view.due;
      totalWallet += view.wallet;
    }
  }

  const udhaari: UdhaariSummary[] = [];
  let totalUdhaariOutstanding = 0n;
  for (const [id, info] of udMeta) {
    const v = ledger.udhaari(id);
    if (!v) continue;
    const m = udhaariMeta[id] ?? {name: id, mobile: ''};
    udhaari.push({
      id,
      name: m.name,
      mobile: m.mobile,
      date: info.date,
      original: v.original,
      given: v.given,
      repaid: v.repaid,
      outstanding: v.outstanding,
      status: v.status
    });
    totalUdhaariOutstanding += v.outstanding;
  }

  const rpt = ledger.report('1900-01-01', '2199-12-31');
  const bal = (accountId: string): bigint => rpt.rows.find(r => r.id === accountId)?.closing ?? 0n;

  const reversibleManualIds = [...manualIds].filter(id => !reversedIds.has(id));

  return {
    revision,
    anchor,
    loans,
    udhaari,
    entries: ledger.entries(),
    reversibleManualIds,
    lockedThrough,
    cashBalance: bal('cash'),
    bankBalance: bal('bank'),
    netLiquid: rpt.netLiquid,
    interestIncome: -bal('interest-income'),
    capitalBalance: -bal('capital'),
    expenseBalance: bal('expense'),
    totalPrincipal,
    totalDue,
    totalWallet,
    totalUdhaariOutstanding
  };
}

export interface UnlockedRuntime {
  owner: string;
  gate: AppLockController;
  session: object;
  handle: WebFinancialHandle;
  authorizeCritical: (action: CriticalAction, digest: string, pin: string) => Promise<object>;
  commitEvents: (events: readonly FinancialEvent[], expectedRevision: bigint, expectedAnchor: string) => Promise<{revision: bigint; anchor: string}>;
  close: () => void;
}

export async function createGate(owner = DEFAULT_OWNER): Promise<AppLockController> {
  return new AppLockController({
    owner,
    verifyOwner: async () => owner,
    verifyPin: (pin: string) => verifyStoredPin(pin, owner)
  });
}

export async function openUnlockedRuntime(gate: AppLockController, pin: string, owner = DEFAULT_OWNER): Promise<UnlockedRuntime> {
  await gate.authenticate();
  const session = await gate.unlock(pin);
  const key = await getOrCreateLocalLedgerKey(owner);
  const handle = await openWebFinancialService({
    name: DEFAULT_DB_NAME,
    gate,
    owner,
    stream: DEFAULT_STREAM,
    key,
    session
  });

  try {
    await handle.service.inspectRecovery();
  } catch (err) {
    if (err instanceof Error && (err.message.includes('CHECKPOINT_MISSING') || err.message.includes('JOURNAL_MISSING'))) {
      await handle.service.initialize();
    } else {
      handle.close();
      throw err;
    }
  }

  return {
    owner,
    gate,
    session,
    handle,
    authorizeCritical: (action, digest, criticalPin) => gate.authorizeCritical(session, action, digest, criticalPin),
    async commitEvents(events, expectedRevision, expectedAnchor) {
      const res = await handle.service.commit(events, expectedRevision, expectedAnchor);
      return {revision: res.revision, anchor: res.anchor};
    },
    close: () => handle.close()
  };
}

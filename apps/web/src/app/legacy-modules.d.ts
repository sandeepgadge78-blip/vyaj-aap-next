declare module '@vyaj/security/app-lock.mjs' {
  export type CriticalAction =
    | 'settlement'
    | 'reversal'
    | 'restore'
    | 'import'
    | 'month-close'
    | 'key-rotation'
    | 'export'
    | 'delete';

  export interface LockStatus {
    readonly active: boolean;
    readonly identity: boolean;
    readonly visible: boolean;
    readonly failures: number;
    readonly retryAfterMs: number;
  }

  export class AppLockController {
    constructor(opts: {
      owner: string;
      verifyOwner: () => Promise<string>;
      verifyPin: (pin: string) => Promise<boolean>;
      clock?: () => number;
    });
    authenticate(): Promise<boolean>;
    unlock(pin: string): Promise<object>;
    lock(): void;
    signOut(): void;
    suspend(): void;
    resume(): void;
    assert(session: object, owner: string): boolean;
    activity(session: object): void;
    tick(): boolean;
    status(): LockStatus;
    authorizeCritical(session: object, action: CriticalAction, digest: string, pin: string): Promise<object>;
    consumeCritical(session: object, token: object, action: CriticalAction, digest: string): boolean;
  }
}

declare module '@vyaj/data/web-financial-service.mjs' {
  export interface RecoveryStatus {
    status: 'confirmed' | 'awaiting-write' | 'candidate-observed';
    head: { revision: number; anchor: string };
    pending?: { revision: number; anchor: string };
  }

  export interface BackupSummary {
    owner: string;
    stream: string;
    createdBusinessDate: string;
    status: string;
    confirmedEvents: number;
    pendingEvents: number;
    confirmedLiquidPaise: bigint;
    afterPendingLiquidPaise: bigint;
  }

  export interface VaultEntryMeta {
    time: number;
    tier: string;
    tags: string[];
    month: string;
    businessDate: string;
    fingerprint: string;
  }

  export interface WebFinancialHandle {
    service: {
      initialize(): Promise<{ revision: bigint; anchor: string }>;
      read(expectedAnchor?: string): Promise<{ revision: bigint; anchor: string; log: readonly string[] }>;
      commit(events: readonly unknown[], expectedRevision: bigint, expectedAnchor?: string): Promise<{ posted: number; duplicates: number; revision: bigint; anchor: string }>;
      inspectRecovery(): Promise<RecoveryStatus>;
      resumeRecovery(targetAnchor: string, permit: object): Promise<{ revision: bigint; anchor: string }>;
    };
    backup: {
      vault: {
        prepareSchedule(secret: string, onError: (err: Error) => void): Promise<{ digest: string; start(permit: object): Promise<{ status: string; next: number }> }>;
        stop(): void;
        prepareConfigureRetention(secret: string, cfg: { halfMonthlyEnabled: boolean }): Promise<{ digest: string; apply(permit: object): Promise<{ halfMonthlyEnabled: boolean }> }>;
        prepareSaveCopy(secret: string, tier: 'manual' | 'emergency'): Promise<{ digest: string; save(permit: object): Promise<VaultEntryMeta> }>;
        prepareMonthlyFinal(secret: string, month: string, opts?: { pruneRedundant?: boolean }): Promise<{ digest: string; finalize(permit: object): Promise<{ month: string; time: number; fingerprint: string; deletedTimes: number[] }> }>;
        preparePruneMonth(secret: string, month: string): Promise<{ digest: string; prune(permit: object): Promise<{ month: string; keptPermanentTime: number; deletedTimes: number[] }> }>;
        list(before?: number): Promise<number[]>;
        listEntries(opts?: { tier?: string; month?: string; before?: number }): Promise<VaultEntryMeta[]>;
        status(): Promise<{
          halfMonthlyEnabled: boolean;
          lastChecked: number | null;
          lastSaved: number | null;
          halfMonthlyMonths: Record<string, { time: number; fingerprint: string; businessDate: string }>;
          permanentMonths: Record<string, { time: number; fingerprint: string; businessDate: string; verifiedAt: number; pendingEvents: number }>;
          counts: Record<string, number>;
        }>;
        prepareDownload(time: number): Promise<{ digest: string; download(permit: object): Blob }>;
      };
      prepareExport(secret: string): Promise<{ summary: BackupSummary; digest: string; download(permit: object): Blob }>;
      previewRestore(file: Blob, secret: string): Promise<{ summary: BackupSummary; digest: string; apply(permit: object): Promise<{ status: string; headAnchor: string }> }>;
    };
    close(): void;
  }

  export function openWebFinancialService(opts: {
    name: string;
    gate: object;
    owner: string;
    stream: string;
    key: CryptoKey;
    session: object;
  }): Promise<WebFinancialHandle>;
}

declare module '@vyaj/backup/browser-archive.mjs' {
  export function createBackupRecoveryKey(): string;
  export function deriveRestoreLedgerKey(file: Blob, secret: string, owner: string, stream: string): Promise<CryptoKey>;
}

declare module '@vyaj/data/legacy-migration.mjs' {
  export function decryptLegacyBackupEnvelope(input: unknown, passphrase: string): Promise<{ formatVersion: number; payload: Record<string, unknown> }>;
  export function planLegacyMigration(rawImage: Record<string, unknown>, opts?: { expectedOwnerUid?: string | null }): Promise<{
    ok: boolean;
    fingerprint: string;
    errors: readonly string[];
    warnings: readonly string[];
    summary: {
      borrowers: number;
      closedAccounts: number;
      deletedAccounts: number;
      udhaari: number;
      cashbookEntries: number;
      documents: number;
      closedMonths: number;
      unclosedArchives: number;
      totalPrincipalPaise: bigint;
      totalWalletPaise: bigint;
      totalUdhaariRemainingPaise: bigint;
    };
    normalized: unknown;
  }>;
}

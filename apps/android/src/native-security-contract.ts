/**
 * Typed native Android / Capacitor bridge contracts for Phase 10 native integration.
 * Web/PWA runtime safely detects capability and never bypasses PBKDF2 PIN lockout.
 */

export interface NativePlatformCapabilities {
  readonly runtime: 'capacitor-android' | 'web-pwa';
  readonly biometricAvailable: boolean;
  readonly flagSecureSupported: boolean;
  readonly keystoreAvailable: boolean;
  readonly sqliteAvailable: boolean;
}

export interface NativeSecurityBridge {
  getCapabilities(): Promise<NativePlatformCapabilities>;
  setScreenPrivacy(enabled: boolean): Promise<boolean>;
  verifyBiometricPrompt(reason: string): Promise<boolean>;
  scheduleCatchupReminderCheck(): Promise<boolean>;
}

import type {NativePlatformCapabilities} from '../../../android/src/native-security-contract.js';

export function detectPlatformCapabilities(): NativePlatformCapabilities {
  const cap = (typeof window !== 'undefined'
    ? (window as unknown as {Capacitor?: {isNativePlatform?: () => boolean; getPlatform?: () => string}}).Capacitor
    : undefined);
  const isNativeAndroid = Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android');
  const webAuthn = typeof window !== 'undefined' && 'PublicKeyCredential' in window;
  return {
    runtime: isNativeAndroid ? 'capacitor-android' : 'web-pwa',
    biometricAvailable: isNativeAndroid || webAuthn,
    flagSecureSupported: isNativeAndroid,
    keystoreAvailable: isNativeAndroid,
    sqliteAvailable: isNativeAndroid
  };
}

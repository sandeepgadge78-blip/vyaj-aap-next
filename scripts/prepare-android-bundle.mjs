import {execSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

console.log('1. Building Web/PWA bundle (dist/web)...');
execSync(`${npx} tsc -p tsconfig.finance.json`, {cwd: root, stdio: 'inherit'});
execSync(`${npx} vite build`, {cwd: root, stdio: 'inherit'});

const capPath = join(root, 'apps/android/capacitor.config.json');
const cap = JSON.parse(readFileSync(capPath, 'utf8'));
console.log(`2. Capacitor config verified: appId=${cap.appId}, webDir=${cap.webDir}`);

const hasDist = existsSync(join(root, 'dist/web/index.html'));
const hasManifest = existsSync(join(root, 'dist/web/manifest.webmanifest'));
const hasSw = existsSync(join(root, 'dist/web/sw.js'));
console.log(`3. Output check: index.html=${hasDist}, manifest=${hasManifest}, sw.js=${hasSw}`);

const hasAndroidHome = Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT);
console.log(`4. Local Android SDK env: ${hasAndroidHome ? 'FOUND' : 'MISSING (Install Android Studio + SDK on target build host)'}`);
if (!hasAndroidHome) {
  console.log('   Next on Android SDK host: npm i @capacitor/core @capacitor/cli @capacitor/android && npx cap add android && npx cap sync android && cd android && ./gradlew assembleDebug');
}

import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, resolve} from 'node:path';

function walk(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full, exts));
    else if (exts.some(e => name.endsWith(e))) out.push(full);
  }
  return out;
}

export function verifyArchitecture(rootDir = resolve(import.meta.dirname, '..')) {
  const violations = [];

  // 1. Domain purity: packages/financial-core/src & navigation/core.ts
  const financeFiles = walk(join(rootDir, 'packages/financial-core/src'), ['.ts']);
  for (const f of financeFiles) {
    const src = readFileSync(f, 'utf8');
    if (/from\s+['"](?:react|firebase|node:)/.test(src)) {
      violations.push(`FINANCE_PURE_IMPORT:${f}`);
    }
    if (/\b(?:window|document|localStorage|indexedDB|fetch)\b/.test(src)) {
      violations.push(`FINANCE_DOM_GLOBAL:${f}`);
    }
  }
  const navCore = readFileSync(join(rootDir, 'apps/web/src/navigation/core.ts'), 'utf8');
  if (/from\s+['"](?:react|firebase)/.test(navCore) || /\b(?:window|document|localStorage|indexedDB)\b/.test(navCore)) {
    violations.push('NAV_CORE_DOM_PURITY');
  }

  // 2. Secret / open-rule scan across packages, apps, firebase, scripts
  const codeRoots = ['packages', 'apps', 'firebase', 'scripts'].map(d => join(rootDir, d));
  for (const dir of codeRoots) {
    for (const f of walk(dir, ['.ts', '.tsx', '.js', '.mjs', '.json', '.rules', '.html'])) {
      const src = readFileSync(f, 'utf8');
      if (/GOCSPX-[A-Za-z0-9_-]{12,}/.test(src)) violations.push(`SECRET_GOCSPX:${f}`);
      if (/-----BEGIN (?:RSA |EC |)PRIVATE KEY-----/.test(src)) violations.push(`SECRET_PRIVATE_KEY:${f}`);
      if (f.endsWith('.rules') && /allow\s+read,\s*write\s*:\s*if\s+true\b/.test(src)) {
        violations.push(`OPEN_FIRESTORE_RULES:${f}`);
      }
    }
  }

  // 3. Default deny Firestore rule check
  const defaultRules = readFileSync(join(rootDir, 'firebase/firestore.rules'), 'utf8');
  if (!/allow\s+read,\s*write\s*:\s*if\s+false\s*;/.test(defaultRules)) {
    violations.push('DEFAULT_DENY_MISSING');
  }

  // 4. PWA manifest & SW check
  const manifestRaw = readFileSync(join(rootDir, 'apps/web/public/manifest.webmanifest'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  if (manifest.display !== 'standalone' || manifest.orientation !== 'portrait') {
    violations.push('PWA_MANIFEST_MODE');
  }
  const swSrc = readFileSync(join(rootDir, 'apps/web/public/sw.js'), 'utf8');
  if (!swSrc.includes('CACHE_NAME')) violations.push('PWA_SW_MISSING_CACHE');

  // 5. CSV injection guard presence check in reports.ts
  const reportsSrc = readFileSync(join(rootDir, 'apps/web/src/app/reports.ts'), 'utf8');
  if (!reportsSrc.includes('\\uFEFF') || !reportsSrc.includes('csvCell')) {
    violations.push('CSV_SAFETY_MISSING');
  }

  return Object.freeze({ok: violations.length === 0, violations: Object.freeze(violations), checkedFinanceFiles: financeFiles.length});
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('verify-architecture.mjs')) {
  const res = verifyArchitecture();
  if (!res.ok) {
    console.error('ARCH_GATE_FAIL', res.violations);
    process.exit(1);
  }
  console.log(`ARCH_GATE_PASS (finance=${res.checkedFinanceFiles}, violations=0)`);
}

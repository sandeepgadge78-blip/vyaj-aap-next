import {execSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const run = cmd => execSync(cmd, {cwd: root, stdio: 'inherit'});

const sha = execSync('git rev-parse --short HEAD', {cwd: root, encoding: 'utf8'}).trim();
console.log(`=== VYAJ INFINITY X Release Gate @ ${sha} ===`);

run(`${npx} tsc -p tsconfig.finance.json`);
run(`${npx} tsc -p tsconfig.navigation.json`);
run(`${npx} tsc -p tsconfig.navigation-demo.json`);
run(`${npx} tsc -p tsconfig.web.json --noEmit`);
run(`${npx} vite build`);
run(`${npx} eslint packages tests scripts`);
run('node scripts/verify-architecture.mjs');

const finTests = readdirSync(join(root, 'tests/finance')).filter(f => f.endsWith('.test.mjs')).map(f => `tests/finance/${f}`);
const dataTests = readdirSync(join(root, 'tests/data')).filter(f => f.endsWith('.test.mjs') && f !== 'journaled-financial-service.test.mjs').map(f => `tests/data/${f}`);
run(`node --test tests/navigation/core.test.mjs ${finTests.join(' ')} ${dataTests.join(' ')}`);

console.log('RELEASE_GATE_CORE_PASS');

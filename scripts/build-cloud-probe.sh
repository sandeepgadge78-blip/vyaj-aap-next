#!/bin/sh
# Isolated auth-only local test page, never part of the financial PWA/offline cache.
set -eu
cd "$(dirname "$0")/.."
node --input-type=module - <<'JS'
import {readFile,writeFile,mkdir,rm,copyFile} from 'node:fs/promises';
const sdk='node_modules/firebase/',root='dist/cloud-probe/';
const pkg=JSON.parse(await readFile(sdk+'package.json','utf8'));
if(pkg.version!=='12.6.0')throw Error('FIREBASE_SDK_VERSION');
await rm(root,{recursive:true,force:true});
await mkdir(root+'packages/security/src',{recursive:true});
for(const f of ['index.html','probe.mjs'])await copyFile('apps/web/cloud-probe/'+f,root+f);
await copyFile('apps/web/business-demo/style.css',root+'style.css');
await copyFile(sdk+'firebase-app.js',root+'firebase-app.js');
// Reuse exact locked SDK; change only its one ESM CDN import to a local asset.
const source=await readFile(sdk+'firebase-auth.js','utf8'),cdn='https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
if(source.split(cdn).length!==2)throw Error('FIREBASE_SDK_IMPORT');
await writeFile(root+'firebase-auth.js',source.replace(cdn,'./firebase-app.js'));
for(const f of ['firebase-owner-gateway.mjs','app-lock.mjs','owner-session.mjs','demo-pin-verifier.mjs'])await copyFile('packages/security/src/'+f,root+'packages/security/src/'+f);
console.log('Isolated cloud auth probe built. No network requests made.');
JS

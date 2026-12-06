import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const root=new URL('../../dist/business-demo/',import.meta.url);
test('verified static-only PWA installs, works offline, rejects altered cache bytes and never stores data',async t=>{
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(!path.startsWith('/demo/')){res.writeHead(404).end();return;}
  const file=path.slice(6)||'index.html';
  if(!/^[a-zA-Z0-9_/-]+\.(html|css|js|mjs|webmanifest|png)$/.test(file)){res.writeHead(404).end();return;}
  const type=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':file.endsWith('.webmanifest')?'application/manifest+json':file.endsWith('.png')?'image/png':'application/javascript';
  try{const body=await readFile(new URL(file,root));res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(body);}catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/demo/',browser=await chromium.launch({executablePath:process.env.VYAJ_TEST_CHROMIUM,headless:true});t.after(()=>browser.close());
 const ctx=await browser.newContext({serviceWorkers:'allow'});const page=await ctx.newPage();t.after(()=>ctx.close());
 await page.goto(base+'?secure=1');
 await page.locator('#offline-shell-install').click();
 await page.waitForFunction(async()=>(await navigator.serviceWorker.getRegistration('./'))?.active?.state==='activated',null,{timeout:20000});
 await page.waitForTimeout(500);await page.goto(base+'index.html?secure=1');await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:5000});assert(await page.locator('#secure-shell').isVisible());
 const cached=await page.evaluate(async()=>{const names=await window.caches.keys(),cache=await window.caches.open(names[0]);return {names,keys:(await cache.keys()).map(r=>new URL(r.url).pathname)};});
 assert.equal(cached.names.length,1);assert(cached.keys.includes('/demo/index.html'));assert(cached.keys.includes('/demo/manifest.webmanifest'));assert(cached.keys.includes('/demo/icon-192.png'));
 assert(cached.keys.every(k=>/\.(html|css|js|mjs|webmanifest|png)$/.test(k)&&!k.includes('sw.js')));
 await ctx.setOffline(true);
 const response=await page.goto(base+'?secure=1');assert.equal(response.status(),200);assert(await page.locator('#secure-login').isVisible());
 assert.equal(await page.locator('#secure-key').inputValue(),'');assert.equal(await page.locator('#secure-pin').inputValue(),'');
 // Actual module worker must work without network using only the hashed static shell.
 await page.goto(base);await page.locator('#guardian-toggle').click();await page.getByRole('button',{name:'Verify hash chain in background'}).click();
 await page.waitForFunction(()=>document.querySelector('#guardian [role=status]')?.textContent.includes('SHA-256 head'));
 assert.match(await page.locator('#guardian [role=status]').textContent(),/Independent head not supplied/);
 await page.evaluate(async()=>{const key=(await window.caches.keys())[0],cache=await window.caches.open(key);await cache.put(new URL('index.html',window.location.href).href,new Response('<html>tampered</html>'));});
 const corrupt=await page.goto(base+'?secure=1');assert.equal(corrupt.status(),503);assert.match(await page.locator('body').textContent(),/Offline shell unavailable/);
});

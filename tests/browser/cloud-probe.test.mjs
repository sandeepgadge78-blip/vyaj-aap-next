import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright-core');
test('isolated auth probe loads pinned SDK locally, rejects unconfirmed config and clears synthetic config',async t=>{
 const root=new URL('../../dist/cloud-probe/',import.meta.url);
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname.slice(1)||'index.html';
  if(!/^[a-zA-Z0-9_/-]+\.(html|css|js|mjs)$/.test(path)){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL(path,root));res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'application/javascript'}).end(bytes);}
  catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.VYAJ_TEST_CHROMIUM,headless:true});t.after(()=>browser.close());
 const page=await browser.newPage();const external=[];
 await page.route('**/*',route=>{if(route.request().url().startsWith(base+'/'))return route.continue();external.push(route.request().url());return route.abort();});
 await page.goto(base);assert.equal(await page.locator('#email-signin').isDisabled(),true);assert.equal(await page.locator('#enroll').isDisabled(),true);
 await page.locator('#configure').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Stopped'));
 await page.locator('#api-key').fill('AIza'+'x'.repeat(35));await page.locator('#app-id').fill('1:1234:web:abcdef');await page.locator('#owner').fill('synthetic-owner');
 await page.locator('#demo-confirm').check();await page.locator('#configure').click();
 await page.waitForFunction(()=>!document.querySelector('#email-signin').disabled);
 assert.equal(await page.locator('#verify').isDisabled(),true);assert.equal(await page.locator('#enroll').isEnabled(),true);assert.deepEqual(external,[]);
 await page.locator('#signout').click();await page.waitForFunction(()=>!document.querySelector('#configure').disabled);
 assert.equal(await page.locator('#api-key').inputValue(),'');assert.equal(await page.locator('#owner').inputValue(),'');assert.equal(await page.locator('#password').inputValue(),'');
 assert.deepEqual(external,[]);
 // SDK boundary simulation: only the confirmed demo UID can request verification.
 await page.route(base+'/firebase-auth.js',route=>route.fulfill({contentType:'application/javascript',body:`
 export const inMemoryPersistence={},browserPopupRedirectResolver={};
 export const initializeAuth=app=>({app,currentUser:null,authStateReady:async()=>{}});
 export const onIdTokenChanged=(auth,callback)=>{queueMicrotask(callback);return ()=>{};};
 export const GoogleAuthProvider=class {};
 export const signInWithPopup=async()=>{throw Error('not used');};
 export const signInWithEmailAndPassword=async(auth,email)=>({user:auth.currentUser={uid:email.split('@')[0],isAnonymous:false,emailVerified:false}});
 export const getIdTokenResult=async user=>({claims:{aud:'vyaj-infinity-x-demo',iss:'https://securetoken.google.com/vyaj-infinity-x-demo',sub:user.uid,firebase:{sign_in_provider:'password'}}});
 export const sendEmailVerification=async()=>{window.__sent=(window.__sent||0)+1;};
 export const signOut=async auth=>{auth.currentUser=null;window.__signedOut=(window.__signedOut||0)+1;};
 `}));
 await page.reload();
 await page.locator('#api-key').fill('AIza'+'x'.repeat(35));await page.locator('#app-id').fill('1:1234:web:abcdef');await page.locator('#owner').fill('synthetic-owner');
 await page.locator('#demo-confirm').check();await page.locator('#configure').click();
 await page.waitForFunction(()=>!document.querySelector('#enroll').disabled);
 for(const [email,expected,sent] of [['wrong@example.test','Stopped:',0],['synthetic-owner@example.test','Verification email sent.',1]]){
  await page.locator('#email').fill(email);await page.locator('#password').fill('temporary-test');
  await page.locator('#enroll').click();
  await page.waitForFunction(prefix=>document.querySelector('#status').textContent.startsWith(prefix)&&!document.querySelector('#enroll').disabled,expected);
  assert.equal(await page.evaluate(()=>window.__sent||0),sent);
  assert.equal(await page.locator('#verify').isDisabled(),true);
  assert.equal(await page.locator('#password').inputValue(),'');
 }
 assert.equal(await page.evaluate(()=>window.__signedOut),2);
 assert.deepEqual(external,[]);
});

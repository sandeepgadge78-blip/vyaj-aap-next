import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright-core');
let server,browser,url;
before(async()=>{
 server=createServer(async(req,res)=>{
  const p=new URL(req.url,'http://127.0.0.1').pathname;
  const file=p==='/'?'index.html':p.slice(1);
  if(!/^[a-zA-Z0-9_/-]+\.(?:html|css|js|mjs)$/.test(file)){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL('../../dist/business-demo/'+file,import.meta.url));
   res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/javascript'}).end(bytes);
  }catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));url='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.VYAJ_TEST_CHROMIUM,headless:true});
});
after(async()=>{await browser?.close();if(server)await new Promise(r=>server.close(r));});
test('mobile four-tab demo, real ledger amounts, promise reschedule and receipt',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);
 await page.locator('#summary .metric').first().waitFor({timeout:5000});assert.match(await page.locator('#summary').textContent(),/45000\.00/);
 assert.equal(await page.locator('#tabs button').count(),4);
 await page.getByRole('button',{name:'मुद्दल / दर'}).click();
 assert.match(await page.locator('#panel').textContent(),/4500\.00/);
 await page.getByRole('button',{name:'वायदे / संपर्क'}).click();
 await page.getByRole('button',{name:'+3 दिवस'}).click();assert.match(await page.locator('#panel').textContent(),/2026-12-11/);
 await page.getByRole('button',{name:'पूर्ण',exact:true}).click();assert.match(await page.locator('#panel').textContent(),/completed/);
 await page.getByRole('button',{name:'पुन्हा सुरू'}).click();assert.match(await page.locator('#panel').textContent(),/pending/);
 await page.getByRole('button',{name:'साधने'}).click();
 await page.getByRole('button',{name:'Receipt preview'}).click();assert.match(await page.locator('#panel').textContent(),/1500\.00/);
 await page.getByRole('button',{name:'दिवसाच्या नोंदी'}).click();assert.match(await page.locator('#panel').textContent(),/loan-payment/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(errors,[]);
});
test('desktop customer filter, no result, and month switch preserves distinct account values',async t=>{
 const page=await browser.newPage({viewport:{width:1280,height:840}});t.after(()=>page.close());
 await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});assert.match(await page.locator('#summary').textContent(),/45000\.00/);
 await page.locator('#query').evaluate(n=>{n.value='Meera';n.dispatchEvent(new Event('input'));});assert.match(await page.locator('#summary').textContent(),/21000\.00/);
 await page.locator('#query').evaluate(n=>{n.value='notfound';n.dispatchEvent(new Event('input'));});assert.match(await page.locator('#panel').textContent(),/निवडा/);
 await page.locator('#query').evaluate(n=>{n.value='';n.dispatchEvent(new Event('input'));});await page.locator('#customer').evaluate(n=>{n.value='C1';n.dispatchEvent(new Event('change'));});
 await page.locator('#month').evaluate(n=>{n.value='2027-01';n.dispatchEvent(new Event('change'));});await page.getByRole('button',{name:'मुद्दल / दर'}).click();
 assert.match(await page.locator('#panel').textContent(),/4500\.00/);
});
test('sample conversion preview and confirmation preserves original total and links both accounts',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);
 await page.locator('#summary .metric').first().waitFor({timeout:5000});
 await page.locator('#customer').evaluate(n=>{n.value='C2';n.dispatchEvent(new Event('change'));});
 const before=await page.locator('#summary').textContent();
 await page.getByRole('button',{name:'Conversion preview'}).click();
 await page.getByRole('button',{name:'नमुना Conversion निश्चित करा'}).click();
 assert.match(await page.locator('#panel').textContent(),/converted/);
 assert.equal(await page.locator('#summary').textContent(),before);
 assert.equal(await page.getByRole('button',{name:'Conversion preview'}).count(),0);
});
test('settlement preview and explicit demo confirmation closes posted loan; pending promise blocked',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);
 await page.locator('#summary .metric').first().waitFor({timeout:5000});
 await page.getByRole('button',{name:'Settlement preview L1'}).click();assert.match(await page.locator('#panel').textContent(),/BUSINESS_PENDING_PROMISE/);
 await page.locator('#customer').evaluate(n=>{n.value='C2';n.dispatchEvent(new Event('change'));});
 await page.getByRole('button',{name:'Settlement preview L2'}).click();
 assert.match(await page.locator('#panel').textContent(),/22000.00/);
 await page.getByRole('button',{name:'नमुना Settlement निश्चित करा'}).click();
 assert.match(await page.locator('#panel').textContent(),/closed/);
 assert.equal(await page.getByRole('button',{name:'Settlement preview L2'}).count(),0);
});

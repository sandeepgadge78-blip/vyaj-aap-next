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
test('dashboard filters, widget order/reset, privacy clears financial details and quick open',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);
 const dash=page.locator('#dashboard-content');await dash.locator('[data-widget=progress]').waitFor({timeout:5000});assert.match(await dash.textContent(),/6500.00/);
 await page.locator('#dash-payment').evaluate(n=>{n.value='partial';n.dispatchEvent(new Event('change'));});
 assert.equal(await dash.locator('.customer-row').count(),1);assert.match(await dash.locator('.customer-row').textContent(),/किरण/);
 await page.getByRole('button',{name:'Filters reset'}).click();assert.equal(await dash.locator('.customer-row').count(),2);
 await page.locator('#dash-query').evaluate(n=>{n.value='Meera';n.dispatchEvent(new Event('input'));});
 assert.equal(await dash.locator('.customer-row').count(),1);
 await dash.locator('.customer-row button').click();assert.equal(await page.locator('#customer').inputValue(),'C2');
 await page.locator('#dashboard details summary').click();
 await page.getByRole('button',{name:'व्याज वसुली वर',exact:true}).click();
 assert.equal(await dash.locator('[data-widget]').first().getAttribute('data-widget'),'progress');
 await page.locator('#widget-options input').first().uncheck();assert.equal(await dash.locator('[data-widget=progress]').count(),0);
 await page.getByRole('button',{name:'Widgets reset'}).click();assert.equal(await dash.locator('[data-widget=progress]').count(),1);
 await page.locator('#privacy').click();assert.equal(await dash.textContent(),'');assert.equal(await page.locator('#summary').textContent(),'');assert.equal(await page.locator('#customer option').count(),0);assert.equal(await page.locator('#dash-query').inputValue(),'');
 await page.locator('#privacy').click();assert.equal(await dash.locator('[data-widget=progress]').count(),1);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(errors,[]);
});
test('reminder centre marks due slots, previews drafts, resets manual status and clears on privacy',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});
 await page.locator('#notice-toggle').click();const n=page.locator('#notice-content');
 assert.match(await n.textContent(),/वेळ झालेली 2/);
 await page.getByRole('button',{name:'पाहिले 10:00',exact:true}).click();assert.match(await n.textContent(),/वेळ झालेली 1/);assert.match(await n.textContent(),/acknowledged/);
 await page.getByRole('button',{name:'Next pending draft'}).click();assert.match(await n.textContent(),/प्रत्यक्ष पाठवलेले नाही/);
 await page.getByRole('button',{name:'Manual confirmation नोंदवा'}).click();assert.match(await n.textContent(),/Pending 1/);
 await page.getByRole('button',{name:'मसुदा पाहा P1'}).click();await page.getByRole('button',{name:'Reset confirmation'}).click();assert.match(await n.textContent(),/Pending 2/);
 await page.getByRole('button',{name:'Private test preview'}).click();assert.match(await n.textContent(),/स्थानिक चाचणी पूर्वदर्शन/);
 await page.getByRole('button',{name:'वायदे / संपर्क'}).click();
 await page.locator('#panel input[type=tel]').evaluate(el=>{el.value='0000000003';el.dispatchEvent(new Event('input'));});
 await page.getByRole('button',{name:'नमुना संपर्क जतन करा'}).click();assert.match(await page.locator('#panel').textContent(),/0000000003/);
 await page.locator('#privacy').click();assert.equal(await n.textContent(),'');assert.equal(await page.locator('#panel input[type=tel]').count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(errors,[]);
});

test('document and calculator workflow, receipt/request separation, no posting and privacy cleanup',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});const before=await page.locator('#summary').textContent();
 await page.getByRole('button',{name:'साधने'}).click();
 await page.getByRole('button',{name:'Receipt preview',exact:true}).click();assert.match(await page.locator('svg.qr').first().getAttribute('aria-label'),/RECEIPT REFERENCE/);
 await page.getByRole('button',{name:'Documents / QR L1'}).click();await page.getByRole('button',{name:'Payment request QR'}).click();
 assert.match(await page.locator('svg.qr').last().getAttribute('aria-label'),/DEMO REQUEST/);
 await page.getByRole('button',{name:'Promissory note draft'}).click();assert.match(await page.locator('#panel').textContent(),/UNSIGNED DEMO/);
 await page.getByRole('button',{name:'Calculate interest estimate'}).click();assert.match(await page.locator('#panel').textContent(),/Interest ₹1000.00/);
 await page.getByRole('button',{name:'Compare EMI methods'}).click();assert.match(await page.locator('#panel').textContent(),/EMI estimate — comparison/);
 await page.getByLabel('Document name').fill('test sample');
 await page.getByLabel('Sample image').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP3sAAAAASUVORK5CYII=','base64')});
 await page.getByRole('button',{name:'Upload sample document'}).click();await page.getByRole('button',{name:'View test sample'}).click();
 assert.equal(await page.locator('img.doc-image').count(),1);
 await page.getByRole('button',{name:'Remove test sample',exact:true}).click();await page.getByRole('button',{name:'Confirm remove test sample'}).click();
 await page.getByRole('button',{name:'Restore test sample'}).click();await page.getByRole('button',{name:'View test sample'}).waitFor();
 assert.equal(await page.locator('#summary').textContent(),before);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await page.locator('#privacy').click();assert.equal(await page.locator('svg.qr,img.doc-image').count(),0);assert(! (await page.locator('#panel').textContent()).includes('test sample'));assert.deepEqual(errors,[]);
});
test('day/month activity navigation, filters, drill-down, CSV and privacy',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});await page.getByRole('button',{name:'साधने'}).click();
 await page.getByRole('button',{name:'दिवसाच्या नोंदी'}).click();const explorer=page.locator('[data-activity-explorer]');
 assert.match(await explorer.textContent(),/Actual in ₹1500\.00/);
 await page.getByRole('button',{name:'Previous day'}).click();assert.match(await explorer.textContent(),/नोंद नाही/);
 await page.getByRole('button',{name:'Today',exact:true}).click();
 await page.getByLabel('Activity flow').selectOption('in');assert.match(await explorer.textContent(),/Rows 1/);
 await page.getByRole('button',{name:'Journal pay1'}).click();assert.match(await explorer.textContent(),/bank · Debit ₹1500\.00/);
 await page.getByRole('button',{name:'CSV preview'}).click();assert.match(await explorer.textContent(),/Transaction ID/);
 await page.getByRole('button',{name:'महिना नोंदी'}).click();assert.equal(await explorer.count(),1);
 await page.getByLabel('Activity group').selectOption('newAccounts');assert.match(await explorer.textContent(),/Rows 2/);
 await page.getByLabel('Activity search').fill('Meera');assert.match(await explorer.textContent(),/Rows 1/);
 await page.getByRole('button',{name:'Previous month'}).click();assert.match(await explorer.textContent(),/Rows 0/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await page.locator('#privacy').click();assert.equal(await explorer.count(),0);assert.deepEqual(errors,[]);
});

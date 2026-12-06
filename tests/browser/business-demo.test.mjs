import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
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
test('profile create/edit, linked guarantor, sample account review and lifecycle guards',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});
 await page.getByRole('button',{name:'New sample customer'}).click();
 await page.getByLabel('Profile name').fill('Synthetic new customer');await page.getByLabel('Profile mobile').fill('0000000003');await page.getByLabel('Company / Department').fill('Sample dept');await page.getByLabel('Profile note').evaluate(n=>{n.value='First line\nSecond line';n.dispatchEvent(new Event('input'));});assert.equal(await page.getByLabel('Profile note').inputValue(),'First line\nSecond line');
 await page.getByRole('button',{name:'Save sample profile'}).click();
 assert.equal(await page.locator('#customer option:checked').textContent(),'Synthetic new customer');
 assert.match(await page.locator('#summary').textContent(),/₹0.00/);
 await page.getByRole('button',{name:'New sample account'}).click();await page.getByLabel('Account label').fill('New test loan');
 await page.getByLabel('Opening principal INR').fill('12345.67');await page.getByLabel('Opening rate %').fill('2.5');
 await page.getByRole('button',{name:'Preview new account'}).click();assert.match(await page.locator('#summary').textContent(),/₹0.00/);
 await page.getByRole('button',{name:'Confirm sample opening'}).click();assert.match(await page.locator('#summary').textContent(),/12345.67/);
 const account=(await page.getByRole('button',{name:/^Guarantors account-/}).textContent()).slice('Guarantors '.length);
 await page.getByRole('button',{name:'Guarantors '+account}).click();await page.getByRole('button',{name:'Link guarantor',exact:true}).click();assert.match(await page.locator('#panel').textContent(),/नमुना जामीनदार/);
 await page.getByRole('button',{name:'Close account '+account}).click();assert.match(await page.locator('#message').textContent(),/BUSINESS_NONZERO/);
 await page.getByRole('button',{name:'Rename '+account}).click();await page.getByLabel('New account label').fill('Renamed sample loan');await page.getByRole('button',{name:'Save account label'}).click();assert.match(await page.locator('#panel').textContent(),/Renamed sample loan/);
 await page.getByRole('button',{name:'वायदे / संपर्क'}).click();await page.getByRole('button',{name:'Edit customer profile'}).click();
 assert.equal(await page.getByLabel('Profile note').inputValue(),'First line\nSecond line');await page.getByLabel('Profile name').fill('Updated sample');await page.getByRole('button',{name:'Save sample profile'}).click();
 assert.equal(await page.locator('#customer option:checked').textContent(),'Updated sample');assert.match(await page.locator('#summary').textContent(),/12345.67/);
 await page.getByRole('button',{name:'New promise',exact:true}).click();await page.getByLabel('Promise due date').fill('2026-12-09');await page.getByLabel('Promise note').fill('Synthetic promise');
 await page.getByRole('button',{name:'Save sample promise'}).click();await page.getByRole('button',{name:'+7 दिवस'}).click();assert.match(await page.locator('#panel').textContent(),/2026-12-16/);
 await page.getByRole('button',{name:/^Cancel promise promise-/}).click();assert.match(await page.locator('#panel').textContent(),/cancelled/);
 await page.getByRole('button',{name:'पुन्हा सुरू'}).click();assert.match(await page.locator('#panel').textContent(),/pending/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(errors,[]);
});
test('financial preview, explicit allocation, wallet deposit/apply, principal movement and udhaari repayment',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});
 const edit=()=>page.getByRole('button',{name:'Financial entry L1',exact:true}).click();
 const preview=()=>page.getByRole('button',{name:'Preview financial entry'}).click();
 const confirm=()=>page.getByRole('button',{name:'Confirm financial entry'}).click();
 await edit();await page.getByLabel('Entry amount INR').fill('100');await preview();assert.match(await page.locator('#message').textContent(),/ALLOCATION_MISMATCH/);
 await page.getByRole('button',{name:'Half due 2026-12'}).click();await preview();assert.match(await page.locator('#summary').textContent(),/3000\.00/);await confirm();assert.match(await page.locator('#summary').textContent(),/1500\.00/);
 await edit();await page.getByLabel('Financial action').selectOption('deposit');await page.getByLabel('Entry amount INR').fill('500');await preview();await confirm();
 await edit();await page.getByLabel('Financial action').selectOption('apply');await page.getByLabel('Entry amount INR').fill('200');await page.getByLabel('Interest allocation 2026-12').fill('200');await preview();await confirm();
 assert.match(await page.locator('#summary').textContent(),/1300\.00/);assert.match(await page.locator('#summary').textContent(),/300\.00/);
 await edit();await page.getByLabel('Entry amount INR').fill('1000');await page.getByLabel('Principal allocation INR').fill('1000');await preview();await confirm();assert.match(await page.locator('#summary').textContent(),/44000\.00/);
 await page.getByRole('button',{name:'मुद्दल / दर'}).click();await page.getByRole('button',{name:'Change future terms L1'}).click();await page.getByLabel('New rate %').fill('5');await page.getByRole('button',{name:'Preview term change'}).click();assert.match(await page.locator('#panel').textContent(),/2200\.00/);await page.getByRole('button',{name:'Confirm term change'}).click();
 await page.locator('#month').fill('2027-01');assert.match(await page.locator('#panel').textContent(),/2200\.00/);
 await page.locator('#month').fill('2026-12');assert.match(await page.locator('#panel').textContent(),/4500\.00/);
 await page.locator('#customer').selectOption('C2');await page.getByRole('button',{name:'हिशोब',exact:true}).click();await page.getByRole('button',{name:'Financial entry U1'}).click();
 await page.getByLabel('Financial action').selectOption('topup');await page.getByLabel('Entry amount INR').fill('50');await preview();await confirm();assert.match(await page.locator('#panel').textContent(),/1050\.00/);await page.getByRole('button',{name:'Financial entry U1'}).click();
 await page.getByRole('button',{name:'Full outstanding'}).click();await preview();await confirm();assert.match(await page.locator('#panel').textContent(),/सध्याची शिल्लक ₹0\.00/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(errors,[]);
});

test('principal topup preview protects original and locked assessment; compound refuses when disabled',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});
 const edit=()=>page.getByRole('button',{name:'Financial entry L1',exact:true}).click(),preview=()=>page.getByRole('button',{name:'Preview financial entry'}).click();
 await edit();await page.getByLabel('Financial action').selectOption('compound');await preview();assert.match(await page.locator('#message').textContent(),/COMPOUND_DISABLED/);
 await page.getByLabel('Financial action').selectOption('assess');await preview();assert.match(await page.locator('#message').textContent(),/ASSESSMENT_EXISTS/);
 await page.getByLabel('Financial action').selectOption('disburse');await page.getByLabel('Entry amount INR').fill('500');await preview();
 await page.getByRole('button',{name:'Confirm financial entry'}).click();assert.match(await page.locator('#summary').textContent(),/45500\.00/);assert.match(await page.locator('#summary').textContent(),/45000\.00/);
 await page.getByRole('button',{name:'मुद्दल / दर'}).click();assert.match(await page.locator('#panel').textContent(),/4500\.00/);
 await page.locator('#month').fill('2027-01');assert.match(await page.locator('#panel').textContent(),/4550\.00/);
});
test('13-column master report, safe CSV, exact cashbook and responsive privacy',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});
 await page.getByRole('button',{name:'Master report',exact:true}).click();const r=page.locator('[data-master-report]');assert.equal(await r.locator('thead th').count(),13);assert.equal(await r.locator('tbody tr').count(),3);
 assert.match(await r.locator('tfoot').textContent(),/Grand total/);assert.match(await r.locator('tfoot').textContent(),/65000\.00/);
 await page.getByRole('button',{name:'Master CSV preview'}).click();assert.match(await r.textContent(),/Customer name/);
 await page.getByRole('button',{name:'Cashbook review',exact:true}).click();assert.match(await page.locator('[data-cashbook-review]').textContent(),/Trial debit/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await page.locator('#privacy').click();assert.equal(await r.count(),0);assert.equal(await page.locator('[data-cashbook-review]').count(),0);
});

test('master A4 print layout produces a single portrait and landscape synthetic page',async t=>{
 const page=await browser.newPage({viewport:{width:1280,height:840}});t.after(()=>page.close());await page.goto(url);await page.locator('#summary .metric').first().waitFor({timeout:5000});
 await page.getByRole('button',{name:'Master report',exact:true}).click();
 await page.evaluate(()=>{window.print=()=>{window.printState={body:document.body.className,target:document.querySelector('.master-paper')?.className};};});
 await page.getByRole('button',{name:'A4 portrait print'}).click();
 const state=await page.evaluate(()=>window.printState);assert.match(state.body,/master-portrait/);assert.match(state.target,/master-paper/);
 const mark=async landscape=>page.evaluate(landscape=>{document.body.className='print-draft '+(landscape?'master-landscape':'master-portrait');document.querySelector('[data-master-report] .report-scroll').closest('.card').classList.add('print-target','master-paper');},landscape);
 for(const landscape of [false,true]){
  await mark(landscape);const pdf=await page.pdf({preferCSSPageSize:true}),data=pdf.toString('latin1'),boxes=[...data.matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
  assert.equal(boxes.length,1);const w=Number(boxes[0][1]),h=Number(boxes[0][2]);assert(Math.abs(w-(landscape?842:595))<3);assert(Math.abs(h-(landscape?595:842))<3);
 }
});
test('06L presentation persists, Guardian compares redacted history and privacy clears diagnostics',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);
 await page.locator('#summary .metric').first().waitFor();
 await page.locator('#settings-toggle').click();await page.locator('#settings select').first().selectOption('light');await page.locator('#settings select').nth(1).selectOption('compact');
 await page.getByRole('button',{name:'Save presentation'}).click();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
 await page.reload();await page.locator('#summary .metric').first().waitFor();assert.equal(await page.locator('html').getAttribute('data-density'),'compact');
 await page.locator('#guardian-toggle').click();assert.match(await page.locator('#guardian').textContent(),/PASS: current reconciliation/);
 await page.getByRole('button',{name:'Comparison',exact:true}).click();await page.getByRole('button',{name:'Review snapshot'}).click();
 assert.match(await page.locator('#guardian').textContent(),/65000\.00/);assert.match(await page.locator('#guardian').textContent(),/Historical snapshot/);
 await page.getByRole('button',{name:'Crash monitor',exact:true}).click();await page.evaluate(()=>window.dispatchEvent(new window.ErrorEvent('error',{message:'private synthetic error'})));
 await page.getByRole('button',{name:'Refresh crash counts'}).click();assert.match(await page.locator('#guardian').textContent(),/uncaught errors: 1/);assert(! (await page.locator('#guardian').textContent()).includes('private synthetic error'));
 await page.locator('#privacy').click();assert.equal(await page.locator('#guardian').textContent(),'');assert.equal(await page.locator('#settings').textContent(),'');
 assert(!await page.locator('#guardian-toggle').isVisible());assert.deepEqual(errors,[]);
});
test('Phase 06 secure UI reuses ledger forms, commits before display, PIN and lock enforce retained head',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url+'/?secure=1');
 const key='ab'.repeat(32),pin='142857',login=async(mode,anchor='')=>{
  await page.locator('#secure-mode').selectOption(mode);await page.locator('#secure-anchor').evaluate((n,v)=>{n.value=v;n.dispatchEvent(new Event('input'));},anchor);assert.equal(await page.locator('#secure-anchor').inputValue(),anchor);
  await page.locator('#secure-key').fill(key);await page.locator('#secure-pin').fill(pin);await page.locator('#secure-open').click();
 };
 assert(!await page.locator('#business-content').isVisible());
 await login('initialize');await page.locator('#secure-controls').waitFor();const empty=await page.locator('#secure-head').inputValue();assert.match(empty,/^[a-f0-9]{64}$/);
 await page.locator('#secure-seed').click();await page.locator('#summary .metric').first().waitFor();
 const seed=await page.locator('#secure-head').inputValue();assert.notEqual(seed,empty);
 await page.locator('#guardian-toggle').click();await page.locator('#guardian').getByRole('button',{name:'Tests & queue'}).click();
 await page.getByRole('button',{name:'Inspect local recovery queue'}).click();await page.getByText(/Local recovery: confirmed.*pending events 0/).waitFor({state:'attached'});
 await page.locator('#guardian-toggle').click();

 await page.getByRole('button',{name:'वायदे / संपर्क'}).click();await page.getByRole('button',{name:'+3 दिवस'}).click();
 await page.getByText('वायदा 2026-12-11',{exact:true}).waitFor({state:'attached'});const changed=await page.locator('#secure-head').inputValue();assert.notEqual(changed,seed);
 await page.locator('#secure-lock').click();assert(!await page.locator('#business-content').isVisible());assert.equal(await page.locator('#summary').textContent(),'');assert.equal(await page.locator('#secure-key').inputValue(),'');
 await login('resume',seed);await page.waitForFunction(()=>document.getElementById('secure-status').textContent.startsWith('Stopped:'),{},{timeout:5000});assert(!await page.locator('#business-content').isVisible());
 await login('resume',changed);await page.locator('#business-content').waitFor();
 await page.getByRole('button',{name:'वायदे / संपर्क'}).click();assert.match(await page.locator('#panel').textContent(),/2026-12-11/);
 await page.locator('#secure-backups').click();await page.getByRole('button',{name:'Save Manual backup'}).waitFor();
 await page.getByLabel('Separate backup recovery key').fill('cd'.repeat(32));
 page.once('dialog',d=>d.accept(pin));await page.getByRole('button',{name:'Save Manual backup'}).click();
 await page.waitForFunction(()=>document.getElementById('secure-vault').textContent.includes('Copies: 1'),{},{timeout:5000});
 const download=page.waitForEvent('download');page.once('dialog',d=>d.accept(pin));await page.getByRole('button',{name:'Download encrypted archive'}).click();assert.match((await download).suggestedFilename(),/\.vyaj$/);
 await page.locator('#secure-logout').click();await page.locator('#secure-login').waitFor();assert.equal(await page.locator('#secure-vault').textContent(),'');assert(!await page.locator('#business-content').isVisible());assert.deepEqual(errors,[]);
});

test('Phase 06 scoped report UI and annual analytics retain whole-business master report',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);await page.locator('#summary .metric').first().waitFor();
 await page.locator('#master-shortcut').click();const report=page.locator('[data-master-report]');assert.equal(await report.locator('tbody tr').count(),3);
 await report.getByLabel('Report scope').selectOption('customer:C1');assert.equal(await report.locator('tbody tr').count(),1);
 await report.getByLabel('Report scope').selectOption('guarantor:G1');assert.equal(await report.locator('tbody tr').count(),1);
 await report.getByLabel('Report scope').selectOption('all');assert.equal(await report.locator('tbody tr').count(),3);
 await page.locator('#annual-shortcut').click();assert.match(await page.locator('[data-annual-report]').textContent(),/Accrual result/);
});
test('Phase 06 integrated navigation modes and repeated Back do not resurrect screens',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);await page.locator('#summary .metric').first().waitFor();
 await page.locator('#nav-mode').selectOption('business');assert.equal(await page.locator('#nav-bar button').count(),5);
 const length=await page.evaluate(()=>window.history.length);
 await page.locator('#nav-bar').getByRole('button',{name:'Cashbook'}).click();assert.equal(await page.locator('[data-cashbook-review]').count(),1);
 await page.locator('#nav-bar').getByRole('button',{name:'Day'}).click();
 assert.equal(await page.evaluate(()=>window.history.length),length);
 await page.locator('#nav-back').click();await page.waitForFunction(()=>window.history.state.kind==='base');
 assert.equal(await page.locator('[data-cashbook-review]').count(),0);
 assert(! (await page.locator('#panel').textContent()).includes('Activity explorer'));
 await page.locator('#nav-mode').selectOption('advanced');assert.equal(await page.locator('#nav-bar button').count(),5);
 await page.locator('#nav-bar').getByRole('button',{name:'Reports'}).click();assert.equal(await page.locator('[data-master-report]').count(),1);
 await page.locator('#nav-back').click();await page.waitForFunction(()=>window.history.state.kind==='base');assert.equal(await page.locator('[data-master-report]').count(),0);
 await page.goForward();assert.equal(await page.locator('[data-master-report]').count(),0);
});

test('Phase 07 cashbook preview/correction and profile/mode settings are usable',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);
 await page.locator('#summary .metric').first().waitFor({timeout:5000});
 await page.getByRole('button',{name:'Cashbook review',exact:true}).click();
 await page.getByLabel('Cashbook amount INR').evaluate(n=>{n.value='123.45';});
 await page.getByLabel('Cashbook note').evaluate(n=>{n.value='Synthetic expense';});
 await page.getByRole('button',{name:'Preview cashbook entry'}).click();
 assert.match(await page.locator('[data-cashbook-review]').textContent(),/123.45/);
 await page.getByRole('button',{name:'Confirm cashbook entry',exact:true}).click();
 assert.match(await page.locator('[data-cashbook-review]').textContent(),/Synthetic expense/);
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Correct erroneous entry'}).click();assert.match(await page.locator('[data-cashbook-review]').textContent(),/Corrected:/);
 await page.locator('#settings-toggle').click();await page.getByLabel('Operating mode').selectOption('pro');await page.getByRole('button',{name:'Save presentation'}).click();
 assert.equal(await page.locator('#cashbook-shortcut').evaluate(n=>n.style.order),'0');
 await page.getByLabel('Business name').evaluate(n=>{n.value='Synthetic shop';});await page.getByLabel('Own UPI ID').evaluate(n=>{n.value='sample@example';});
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Save business profile'}).click();
 assert.equal(await page.getByLabel('Business name').inputValue(),'Synthetic shop');
 assert.equal(await page.getByLabel('Own UPI ID').inputValue(),'sample@example');
 assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('sample@example')),false);
 await page.getByRole('button',{name:'साधने'}).click();
 await page.getByRole('button',{name:'Documents / QR L1'}).click();
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Configured UPI request preview'}).click();
 assert.match(await page.locator('#panel').textContent(),/PAYMENT REQUEST — NOT RECEIVED/);
 assert.match(await page.locator('#panel svg.qr').getAttribute('aria-label'),/^upi:\/\/pay\?pa=sample%40example/);
 await page.locator('#privacy').click();assert.equal(await page.locator('#settings').textContent(),'');
});

test('Phase 08 actual XLSX download and read-only bank statement reconciliation',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);
 await page.locator('#summary .metric').first().waitFor({timeout:5000});
 await page.getByRole('button',{name:'Master report',exact:true}).click();
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Master XLSX'}).click();
 const file=await download;assert.match(file.suggestedFilename(),/master-2026-12.xlsx/);
 const path=await file.path(),raw=await readFile(path);assert.equal(raw.readUInt32LE(0),0x04034b50);
 await page.getByRole('button',{name:'Cashbook review',exact:true}).click();
 await page.getByLabel('Statement opening INR').evaluate(n=>{n.value='0';});
 await page.getByLabel('Statement closing INR').evaluate(n=>{n.value='1500';});
 await page.getByLabel('Statement CSV').evaluate(n=>{n.value='Date,Reference,Direction,Amount\n2026-12-05,sample,in,1500';});
 await page.getByRole('button',{name:'Review bank statement'}).click();
 assert.match(await page.locator('[data-cashbook-review]').textContent(),/Exact candidate set — NOT independently verified/);
 assert.match(await page.locator('[data-cashbook-review]').textContent(),/sample ↔ pay1/);
 await page.locator('#privacy').click();assert.equal(await page.locator('[data-cashbook-review]').count(),0);
});
test('Phase 08 multi-group A4 report includes each account exactly once and grand totals',async t=>{
 const page=await browser.newPage({viewport:{width:1280,height:840}});t.after(()=>page.close());await page.goto(url);
 await page.locator('#summary .metric').first().waitFor({timeout:5000});
 for(let i=0;i<8;i++){
  await page.getByRole('button',{name:'New sample account'}).click();
  await page.getByLabel('Account type').selectOption('udhaari');
  await page.getByLabel('Account label').evaluate((n,i)=>{n.value='Synthetic '+i;},i);
  await page.getByLabel('Opening principal INR').evaluate(n=>{n.value='1.23';});
  await page.getByRole('button',{name:'Preview new account'}).click();
  await page.getByRole('button',{name:'Confirm sample opening'}).click();
 }
 await page.getByRole('button',{name:'Master report',exact:true}).click();
 assert.equal(await page.locator('[data-master-report] tbody tr').count(),11);
 await page.evaluate(()=>{window.print=()=>{globalThis.printCapture=document.querySelector('.master-groups').outerHTML;};});
 await page.getByRole('button',{name:'A4 portrait print'}).click();
 await page.evaluate(()=>{document.body.className='print-draft master-portrait';document.querySelector('[data-master-report]').insertAdjacentHTML('beforeend',globalThis.printCapture);});
 assert.equal(await page.locator('.master-groups .master-group').count(),2);
 assert.equal(await page.locator('.master-groups tbody tr').count(),11);
 assert.equal(await page.locator('.master-groups .master-group tfoot').count(),2);
 assert.match(await page.locator('.master-groups').textContent(),/Grand total/);
 const pdf=await page.pdf({preferCSSPageSize:true}),boxes=[...pdf.toString('latin1').matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
 assert.equal(boxes.length,3);assert(boxes.every(b=>Math.abs(Number(b[1])-595)<3&&Math.abs(Number(b[2])-842)<3));
});
test('smart review, exact portfolio scenario and redacted Guardian are read-only and clear on privacy',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);
 const before=await page.locator('#summary').textContent();
 await page.locator('#smart-shortcut').click();const smart=page.locator('[data-smart-tools]');await smart.getByLabel('Draft source').selectOption('sms');await smart.getByLabel('Draft text').fill('INR 123.45 credited UPI');await smart.getByRole('button',{name:'Review smart draft'}).click();assert.match(await smart.textContent(),/123\.45/);assert.match(await smart.textContent(),/not proof of payment/);
 await smart.getByLabel('Select verified account').selectOption('L1');
 await smart.getByRole('button',{name:'Open verified entry form'}).click();assert.equal(await page.locator('[data-finance-editor]').count(),0);
 await smart.getByLabel('I verified receipt, date, account and checked for duplicate').check();
 await smart.getByRole('button',{name:'Open verified entry form'}).click();const entry=page.locator('[data-finance-editor]');assert.equal(await entry.getByLabel('Entry amount INR').inputValue(),'123.45');assert.equal(await entry.getByLabel('Entry medium').inputValue(),'upi');
 assert.equal(await entry.getByRole('button',{name:'Confirm financial entry'}).count(),0);await entry.getByRole('button',{name:'Cancel financial entry'}).click();
 await smart.getByRole('button',{name:'Review smart draft'}).click();
 await smart.getByLabel('Draft text').evaluate(n=>{n.value='INR 100';n.dispatchEvent(new Event('input',{bubbles:true}));});assert.equal(await smart.locator('h3').allTextContents().then(v=>v.includes('Unverified draft')),false);
 await page.locator('#intelligence-shortcut').click();const v=page.locator('[data-intelligence]');await v.getByLabel('Scenario recovery percent').fill('50');await v.getByRole('button',{name:'Review portfolio'}).click();assert.match(await v.textContent(),/Hypothetical amount ₹3000\.00/);
 await page.locator('#universal-search-shortcut').click();const search=page.locator('[data-universal-search]');await search.getByLabel('Search all records').fill('L1');await search.getByRole('button',{name:'Search records'}).click();assert.match(await search.textContent(),/accounts · 1/);
 await page.locator('#guardian-toggle').click();assert.match(await page.locator('#guardian').textContent(),/Independent posting balance check: PASS/);
 assert.equal(await page.locator('#summary').textContent(),before);
 await page.locator('#privacy').click();assert.equal(await page.locator('[data-smart-tools],[data-intelligence],[data-universal-search]').count(),0);assert.equal(await page.locator('#guardian').textContent(),'');assert.deepEqual(errors,[]);
});
test('Guardian worker verifies actual double-entry hash chain, independent head comparison, privacy clears proof',async t=>{
 const page=await browser.newPage();t.after(()=>page.close());const errors=[];page.on('pageerror',e=>errors.push(e.message));let workerCount=0;page.on('worker',()=>workerCount++);
 await page.goto(url);await page.locator('#guardian-toggle').click();const action=page.getByRole('button',{name:'Verify hash chain in background'}),proof=page.locator('#guardian [role=status]');
 await action.click();await page.waitForFunction(()=>document.querySelector('#guardian [role=status]')?.textContent.includes('SHA-256 head'));
 const head=(await proof.textContent()).match(/SHA-256 head ([a-f0-9]{64})/)[1];assert.match(await proof.textContent(),/Independent head not supplied/);assert(workerCount>=1);
 const expected=page.getByLabel('Optional independently retained proof head');await expected.fill(head);await action.click();await page.waitForFunction(()=>document.querySelector('#guardian [role=status]')?.textContent.includes('Matches retained head'));
 await expected.evaluate(n=>{n.value='0'.repeat(64);n.dispatchEvent(new Event('input'));});assert.equal(await expected.inputValue(),'0'.repeat(64));await action.click();await page.waitForFunction(()=>document.querySelector('#guardian [role=status]')?.textContent.includes('MISMATCH'));
 const digest=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex'),genesis=k=>digest(['vyaj-ledger-chain-v1','demo','business-integrated-v1',k]);
 const known=digest(['vyaj-ledger-proof-v1','demo','business-integrated-v1',0,0,genesis('events'),genesis('postings')]);
 await expected.evaluate((n,value)=>{n.value=value;n.dispatchEvent(new Event('input'));},known);await page.getByLabel('Retained proof revision (optional)').fill('0');await action.click();
 await page.waitForFunction(()=>document.querySelector('#guardian [role=status]')?.textContent.includes('Matches retained head at revision 0'));
 await page.locator('#privacy').click();assert.equal(await page.locator('#guardian').textContent(),'');assert.deepEqual(errors,[]);
});
test('dashboard pagination preserves full counts and resets after search',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);
 for(let i=1;i<=24;i++){
  await page.getByRole('button',{name:'New sample customer'}).click();
  await page.getByLabel('Profile name').fill('Paging '+String(i).padStart(2,'0'));
  await page.getByRole('button',{name:'Save sample profile'}).click();
 }
 const list=page.locator('[data-widget="customers"]');
 assert.equal(await list.locator('.customer-row').count(),25);
 assert.match(await list.textContent(),/26 \/ 26/);
 await list.getByRole('button',{name:'पुढील ग्राहक'}).click();
 assert.equal(await list.locator('.customer-row').count(),1);
 assert.equal(await list.getByRole('button',{name:'पुढील ग्राहक'}).isDisabled(),true);
 await page.locator('#dash-query').fill('Paging 01');
 assert.equal(await list.locator('.customer-row').count(),1);assert.match(await list.textContent(),/Paging 01/);
 assert.match(await list.textContent(),/1 \/ 26/);
 assert.equal(await list.getByRole('button',{name:'पुढील ग्राहक'}).count(),0);
});
test('privacy immediately revokes an outstanding temporary export URL',async t=>{
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());await page.goto(url);
 await page.evaluate(()=>{
  const revoke=URL.revokeObjectURL.bind(URL),click=window.HTMLAnchorElement.prototype.click;
  const revoked=new Set();
  URL.revokeObjectURL=url=>{revoked.add(url);revoke(url);};
  window.HTMLAnchorElement.prototype.click=function(){
   if(!this.download.endsWith('.xlsx'))return click.call(this);
   const url=this.href;
   document.querySelector('#privacy').click();
   document.documentElement.dataset.exportRevoked=String(revoked.has(url));
  };
 });
 await page.getByRole('button',{name:'Master report',exact:true}).click();
 await page.getByRole('button',{name:'Master XLSX'}).click();
 await page.waitForFunction(()=>document.documentElement.dataset.exportRevoked!==undefined);
 assert.equal(await page.locator('html').getAttribute('data-export-revoked'),'true');
 assert.equal(await page.locator('#summary').textContent(),'');
});

test('legacy encrypted backup UI reviews synthetic file locally, conceals secrets and clears on privacy lifecycle',async t=>{
 const {payload,owner,secret,legacyEnvelope}=await import('../migration/legacy-fixture.mjs');
 const page=await browser.newPage({viewport:{width:375,height:812}});t.after(()=>page.close());
 const net=[];page.on('request',r=>{if(!r.url().startsWith(url))net.push(r.url());});
 await page.goto(url+'/migration-review.html');
 await page.locator('#archive').setInputFiles({name:'legacy.enc.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacyEnvelope(payload())))});
 await page.locator('#owner').fill(owner);await page.locator('#passkey').fill(secret);await page.locator('#review').click();
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Review complete'));
 const content=await page.locator('#result').textContent();assert.match(content,/currentPrincipal: ₹45100.26/);assert.match(content,/Import disabled/);assert(!content.includes('Synthetic test name'));
 assert.equal(await page.locator('#passkey').inputValue(),'');assert.equal(await page.locator('#archive').inputValue(),'');assert.deepEqual(net,[]);
 await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));assert.equal(await page.locator('#result').textContent(),'');
});

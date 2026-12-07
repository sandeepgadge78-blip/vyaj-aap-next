import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)('playwright-core');
const distRoot=join(process.cwd(),'dist','web');
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};

let server,browser,origin;

before(async()=>{
  server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://127.0.0.1').pathname;
    const rel=pathname==='/'?'index.html':pathname.slice(1);
    if(rel.includes('..')){res.writeHead(403).end();return;}
    try{
      const data=await readFile(join(distRoot,rel));
      res.writeHead(200,{'Content-Type':mime[extname(rel)]??'application/octet-stream'}).end(data);
    }catch{
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.VYAJ_TEST_CHROMIUM||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true});
});

after(async()=>{
  await browser?.close();
  await new Promise(resolve=>server?.close(()=>resolve()));
});

test('React app: 6-digit PIN setup, wrong PIN rejection, loan lifecycle, udhaari, calculators, backup export & back navigation',async()=>{
  const ctx=await browser.newContext({acceptDownloads:true,viewport:{width:390,height:844}});
  const page=await ctx.newPage();
  const pageErrors=[];
  page.on('pageerror',e=>pageErrors.push(String(e)));

  await page.goto(origin);
  await page.getByTestId('lock-screen').waitFor({state:'visible'});

  // १. पहिला ६ अंकी PIN सेट करा.
  await page.getByTestId('pin-input').fill('123456');
  await page.getByTestId('pin-confirm').fill('123456');
  await page.getByTestId('pin-submit').click();
  await page.getByTestId('dashboard-screen').waitFor({state:'visible'});

  // २. नवीन कर्ज (₹50,000 @ 2% मासिक), व्याज आकारणी (₹1,000) व पूर्ण वसुली.
  await page.getByTestId('dash-new-loan').click();
  await page.getByTestId('new-loan-form').waitFor({state:'visible'});
  await page.getByTestId('nl-name').fill('रमेश पाटील');
  await page.getByTestId('nl-prin').fill('50000');
  await page.getByTestId('nl-rate').fill('2');
  await page.getByTestId('nl-submit').click();
  await page.getByTestId('customer-detail').waitFor({state:'visible'});

  await page.getByTestId('btn-assess-month').click();
  await page.getByTestId('pay-amount').fill('1000');
  await page.getByTestId('pay-submit').click();

  await page.getByTestId('bottom-home').click();
  await page.getByTestId('dashboard-screen').waitFor({state:'visible'});
  assert.equal(await page.getByTestId('kpi-principal').textContent(),'₹50,000.00');
  assert.equal(await page.getByTestId('kpi-due').textContent(),'₹0.00');

  // ३. Privacy Eye तपासणी.
  await page.getByTestId('btn-privacy').click();
  assert.equal(await page.getByTestId('kpi-principal').textContent(),'₹•••••');
  await page.getByTestId('btn-privacy').click();
  assert.equal(await page.getByTestId('kpi-principal').textContent(),'₹50,000.00');

  // ४. उधारी नोंद.
  await page.getByRole('button',{name:'उधारी'}).click();
  await page.getByTestId('udhaari-screen').waitFor({state:'visible'});
  await page.getByTestId('ud-name').fill('महेश');
  await page.getByTestId('ud-amt').fill('3000');
  await page.getByTestId('ud-submit').click();
  await page.getByText('महेश').waitFor({state:'visible'});

  // ५. BigInt व्याज व EMI कॅल्क्युलेटर.
  await page.getByTestId('bottom-home').click();
  await page.getByRole('button',{name:'कॅल्क्युलेटर'}).click();
  await page.getByTestId('tools-screen').waitFor({state:'visible'});
  assert.match(await page.getByTestId('calc-int-result').textContent(),/₹1,000\.00/);
  assert.match(await page.getByTestId('calc-emi-result').textContent(),/मासिक EMI:/);

  // ६. Encrypted .vyaj Export (Critical PIN Permit).
  await page.getByTestId('bottom-home').click();
  await page.getByRole('button',{name:'बॅकअप व सेटिंग्ज'}).click();
  await page.getByTestId('settings-screen').waitFor({state:'visible'});
  const dlPromise=page.waitForEvent('download');
  await page.getByTestId('btn-export-vyaj').click();
  await page.getByTestId('critical-pin-modal').waitFor({state:'visible'});
  await page.getByTestId('critical-pin-input').fill('123456');
  await page.getByTestId('critical-pin-submit').click();
  const dl=await dlPromise;
  assert.match(dl.suggestedFilename(),/\.vyaj$/);

  // ७. Menu overlay उघडून Back दाबल्यास overlay बंद होतो आणि stale replay होत नाही.
  await page.getByTestId('btn-menu').click();
  await page.getByTestId('overlay-menu').waitFor({state:'visible'});
  await page.goBack();
  assert.equal(await page.getByTestId('overlay-menu').count(),0);

  // ८. Page reload करून चुकीचा व अचूक PIN तसेच Encrypted IndexedDB persistence तपासा.
  await page.reload();
  await page.getByTestId('lock-screen').waitFor({state:'visible'});
  await page.getByTestId('pin-input').fill('000000');
  await page.getByTestId('pin-submit').click();
  await page.getByTestId('lock-error').waitFor({state:'visible'});

  await page.getByTestId('pin-input').fill('123456');
  await page.getByTestId('pin-submit').click();
  await page.getByTestId('dashboard-screen').waitFor({state:'visible'});
  assert.equal(await page.getByTestId('kpi-principal').textContent(),'₹50,000.00');
  assert.deepEqual(pageErrors,[]);
  await ctx.close();
});

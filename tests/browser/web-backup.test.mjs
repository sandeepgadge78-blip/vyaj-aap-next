import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {amount,fixture} from './ledger-harness.mjs';

async function exportDemo(t,status='confirmed'){
  const f=await fixture(t),tab=await f.open({generated:true});
  const initial=await f.call(tab,'initialize');
  const first=status==='empty'?initial:await f.call(tab,'commit',initial.anchor,'opening');
  if(status==='awaiting-write'||status==='candidate-observed'){
    await f.call(tab,'failNext',status==='awaiting-write'?'replace':'confirm');
    await assert.rejects(f.call(tab,'commit',first.anchor,'payment',1n),/TEST_INTERRUPTED/);
  }
  const source=await f.call(tab,'inspect');
  assert.equal(source.status,status==='empty'?'confirmed':status);
  const secret=await f.call(tab,'newSecret'),summary=await f.call(tab,'prepareExport',secret);
  await assert.rejects(f.call(tab,'denyExport'),/CRITICAL_DENIED/);
  const download=tab.waitForEvent('download');
  await f.call(tab,'download');
  const dir=await mkdtemp(join(tmpdir(),'vyaj-browser-backup-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'ledger.vyaj');
  await (await download).saveAs(path);
  const file=await readFile(path);
  assert.ok(!file.includes(Buffer.from('opening')));
  assert.ok(!file.includes(Buffer.from(secret)));
  assert.equal(file.subarray(0,8).toString(),'VYAJBKP1');
  return {f,tab,path,file,secret,source,summary};
}

async function openTarget(b,name=b.f.data.name){
  const page=await b.f.page();
  await page.locator('input').setInputFiles(b.path);
  // जुन्या device ची key येथे उपलब्ध नाही. निवडलेल्या फाइल व स्वतंत्र recovery key वरून नवी key मिळते.
  await page.evaluate(async config=>{globalThis.app=await globalThis.fixture.openFixture(config);},
    {name,fromFile:true,secret:b.secret});
  return page;
}

for(const status of ['confirmed','awaiting-write','candidate-observed']){
  test('download, clear site data and restore '+status+' with only file and independent key',async t=>{
    const b=await exportDemo(t,status),{f,tab,source}=b;
    await tab.evaluate(()=>{localStorage.setItem('synthetic-marker','present');});
    await f.call(tab,'close');
    const cdp=await f.context.newCDPSession(tab);
    await cdp.send('Storage.clearDataForOrigin',{origin:f.origin,storageTypes:'all'});
    assert.deepEqual(await tab.evaluate(async()=>({
      databases:(await indexedDB.databases()).length,marker:localStorage.getItem('synthetic-marker')
    })),{databases:0,marker:null});
    await tab.close();
    const next=await openTarget(b);
    const preview=await f.call(next,'preview',b.secret);
    assert.deepEqual(preview,b.summary);
    assert.equal(preview.confirmedEvents,1);
    assert.equal(preview.confirmedLiquidPaise,amount);
    assert.equal(preview.afterPendingLiquidPaise,status==='confirmed'?amount:2n*amount);
    await assert.rejects(f.call(next,'inspect'),/CHECKPOINT_MISSING/);
    await assert.rejects(f.call(next,'denyRestore'),/CRITICAL_DENIED/);
    const restored=await f.call(next,'apply');
    assert.equal(restored.status,status);
    assert.notEqual(restored.headAnchor,source.head.anchor);
    await next.close();

    const reopened=await openTarget(b);
    let current=await f.call(reopened,'inspect');
    assert.equal(current.status,status);
    if(current.pending){
      assert.notEqual(current.pending.anchor,source.pending.anchor);
      await assert.rejects(f.call(reopened,'commit',current.head.anchor,'other',1n),/RECOVERY_PENDING/);
      await f.call(reopened,'resume',current.pending.anchor);
      current=await f.call(reopened,'inspect');
    }
    const revision=status==='confirmed'?1n:2n;
    assert.deepEqual(await f.call(reopened,'total',current.head.anchor),{revision,amount:revision*amount,balanced:true});
    const retry=await f.call(reopened,'commit',current.head.anchor,status==='confirmed'?'opening':'payment');
    assert.deepEqual(retry,{posted:0,duplicates:1,revision,anchor:current.head.anchor});
  });
}

test('wrong recovery key, tampered file and incorrect partition are rejected before writing',async t=>{
  const b=await exportDemo(t),{f}=b;
  const page=await openTarget(b,'vyaj-demo-'+randomUUID());
  await assert.rejects(f.call(page,'preview',randomBytes(32).toString('hex')),/OperationError/);
  const corrupt=Buffer.from(b.file);
  corrupt[corrupt.length-1]^=1;
  await page.locator('input').setInputFiles({name:'broken.vyaj',mimeType:'application/octet-stream',buffer:corrupt});
  await assert.rejects(f.call(page,'preview',b.secret),/OperationError/);
  await assert.rejects(f.call(page,'inspect'),/CHECKPOINT_MISSING/);
  for(const args of [{owner:'other'},{stream:'other'}]){
    const other=await f.open({name:'vyaj-demo-'+randomUUID(),generated:true,...args});
    await other.locator('input').setInputFiles(b.path);
    await assert.rejects(f.call(other,'preview',b.secret),/OperationError/);
    await assert.rejects(f.call(other,'inspect'),/CHECKPOINT_MISSING/);
  }
});

test('restore never overwrites an existing ledger; competing empty-target restores have a single winner',async t=>{
  const b=await exportDemo(t),{f,tab}=b;
  await tab.locator('input').setInputFiles(b.path);
  await f.call(tab,'preview',b.secret);
  const newer=await f.call(tab,'commit',b.source.head.anchor,'newer',1n);
  await assert.rejects(f.call(tab,'apply'),/RESTORE_TARGET_OCCUPIED/);
  assert.equal((await f.call(tab,'inspect')).head.anchor,newer.anchor);
  const name='vyaj-demo-'+randomUUID(),a=await openTarget(b,name),c=await openTarget(b,name);
  await Promise.all([f.call(a,'preview',b.secret),f.call(c,'preview',b.secret)]);
  const results=await Promise.allSettled([f.call(a,'apply'),f.call(c,'apply')]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.match(results.find(r=>r.status==='rejected').reason.message,/RESTORE_TARGET_OCCUPIED/);
  assert.equal((await f.call(c,'inspect')).head.revision,1);
});

test('aborted two-store write leaves an empty target and an explicit retry succeeds',async t=>{
  const b=await exportDemo(t,'awaiting-write'),{f}=b;
  const page=await openTarget(b,'vyaj-demo-'+randomUUID());
  await f.call(page,'preview',b.secret);
  await f.call(page,'abortInstall');
  await assert.rejects(f.call(page,'apply'),/DB_ABORT|AbortError/);
  await assert.rejects(f.call(page,'inspect'),/CHECKPOINT_MISSING/);
  const restored=await f.call(page,'apply');
  assert.equal(restored.status,'awaiting-write');
  assert.equal((await f.call(page,'inspect')).pending.anchor,restored.pendingAnchor);
});

test('locked session cannot finish an already prepared backup or restore',async t=>{
  const b=await exportDemo(t),{f,tab}=b;
  const page=await openTarget(b,'vyaj-demo-'+randomUUID());
  await f.call(page,'preview',b.secret);
  await f.call(page,'lock');await f.call(tab,'lock');
  await assert.rejects(f.call(page,'apply'),/SESSION_DENIED/);
  await assert.rejects(f.call(tab,'download'),/SESSION_DENIED/);
});

test('a prepared export keeps its original consistent revision while a newer payment is posted',async t=>{
  const b=await exportDemo(t),{f,tab}=b;
  const first=await f.call(tab,'prepareExport',b.secret);
  const newer=await f.call(tab,'commit',b.source.head.anchor,'second',1n);
  const download=tab.waitForEvent('download');
  await f.call(tab,'download');
  await (await download).saveAs(b.path);
  const target=await openTarget(b,'vyaj-demo-'+randomUUID());
  assert.deepEqual(await f.call(target,'preview',b.secret),first);
  assert.equal((await f.call(target,'apply')).status,'confirmed');
  assert.equal((await f.call(target,'inspect')).head.revision,1);
  assert.equal((await f.call(tab,'total',newer.anchor)).revision,2n);
});

test('empty ledger restores zero balance and keeps the normal first-transaction path',async t=>{
  const b=await exportDemo(t,'empty'),{f}=b;
  const page=await openTarget(b,'vyaj-demo-'+randomUUID());
  const preview=await f.call(page,'preview',b.secret);
  assert.equal(preview.confirmedEvents,0);
  assert.equal(preview.confirmedLiquidPaise,0n);
  const restored=await f.call(page,'apply');
  const posted=await f.call(page,'commit',restored.headAnchor);
  assert.deepEqual(await f.call(page,'total',posted.anchor),{revision:1n,amount,balanced:true});
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,amount} from './ledger-harness.mjs';

const start=Date.UTC(2026,11,5),fiveHours=18000000;
async function setup(t,activeTestClock=false){
  const f=await fixture(t),p=await f.open({activeTestClock});
  await p.clock.install({time:new Date(start)});
  await p.clock.pauseAt(new Date(start+1000));
  const now=start+1000;
  const initial=await f.call(p,'initialize');
  const secret=await f.call(p,'newSecret');
  return {f,p,now,initial,secret};
}
test('a running session saves a changed ledger on its five-hour timer, and skips identical content',async t=>{
  const {f,p,now,secret,initial}=await setup(t,true);
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
  await f.call(p,'commit',initial.anchor);
  await p.clock.fastForward(fiveHours-1);
  assert.deepEqual(await f.call(p,'listCopies'),[now]);
  await p.clock.fastForward(1);
  await waitForCopies(f,p,2);
  assert.deepEqual(await f.call(p,'listCopies'),[now+fiveHours,now]);
  assert.equal((await f.call(p,'previewCopy',now+fiveHours,secret)).confirmedLiquidPaise,amount);
  await p.clock.fastForward(fiveHours);
  await waitForCheck(p,f.data.name,now+2*fiveHours);
  assert.deepEqual(await f.call(p,'listCopies'),[now+fiveHours,now]);
  assert.deepEqual(await f.call(p,'listCopies',now+fiveHours),[now]);
});
async function waitForCopies(f,p,count){
  for(let i=0;i<100;i++){
    if((await f.call(p,'listCopies')).length===count)return;
    await new Promise(r=>setTimeout(r,20));
  }
  assert.fail('copy count');
}
async function waitForCheck(p,name,expected){
  for(let i=0;i<100;i++){
    const value=await p.evaluate(name=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('vyaj-backups:'+name,1);
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result,r=db.transaction('clocks').objectStore('clocks').get(['demo','ledger']);
        r.onsuccess=()=>{db.close();resolve(r.result?.checked);};
      };
    }),name);
    if(value===expected)return;
    await new Promise(r=>setTimeout(r,20));
  }
  assert.fail('scheduled check');
}
test('two tabs catch up without duplicate copies, pending transactions are backed up',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await f.call(p,'failNext','replace');
  await assert.rejects(f.call(p,'commit',initial.anchor),/TEST_INTERRUPTED/);
  const b=await f.open();
  for(const tab of [p,b])await tab.clock.setFixedTime(new Date(now+2*fiveHours));
  const results=await Promise.all([f.call(p,'schedule',secret),f.call(b,'schedule',secret)]);
  assert.equal(results.filter(r=>r.status==='saved').length,1);
  const times=await f.call(b,'listCopies');
  assert.deepEqual(times,[now+2*fiveHours,now]);
  const pending=await f.call(b,'previewCopy',times[0],secret);
  assert.equal(pending.status,'awaiting-write');
  assert.equal(pending.afterPendingLiquidPaise,amount);
  const other=await f.open({owner:'other'});
  assert.deepEqual(await f.call(other,'listCopies'),[]);
});
test('failed archive transaction preserves last good copy and the overdue attempt can retry',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await f.call(p,'commit',initial.anchor);
  await p.clock.setFixedTime(new Date(now+fiveHours));
  await f.call(p,'failVaultWrite');
  await assert.rejects(f.call(p,'schedule',secret),/VAULT_ABORT|AbortError/);
  assert.deepEqual(await f.call(p,'listCopies'),[now]);
  assert.equal((await f.call(p,'previewCopy',now,secret)).confirmedEvents,0);
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
});
test('permission, same recovery key, session lock and clock rollback checks',async t=>{
  const {f,p,now,secret}=await setup(t,true);
  await assert.rejects(f.call(p,'schedule',secret,false),/CRITICAL_DENIED/);
  assert.deepEqual(await f.call(p,'listCopies'),[]);
  await f.call(p,'schedule',secret);
  await assert.rejects(f.call(p,'schedule',await f.call(p,'newSecret')),/VAULT_KEY_CHANGED/);
  await p.clock.setFixedTime(new Date(now-1));
  await assert.rejects(f.call(p,'schedule',secret),/VAULT_CLOCK/);
  await p.clock.setFixedTime(new Date(now));
  await f.call(p,'schedule',secret);
  await f.call(p,'lock');
  await p.clock.fastForward(fiveHours);
  assert.match(await p.locator('html').getAttribute('data-schedule-error'),/SESSION_DENIED/);
  const other=await f.open();
  assert.deepEqual(await f.call(other,'listCopies'),[now]);
});

test('a closed handle cancels its timer; a newly authorized session catches up once on reopen',async t=>{
  const {f,p,now,secret,initial}=await setup(t,true);
  await f.call(p,'schedule',secret);
  await f.call(p,'commit',initial.anchor);
  await f.call(p,'close');
  await p.clock.fastForward(2*fiveHours);
  const next=await f.open();
  await next.clock.setFixedTime(new Date(now+2*fiveHours));
  assert.deepEqual(await f.call(next,'listCopies'),[now]);
  assert.equal((await f.call(next,'schedule',secret)).status,'saved');
  assert.equal((await f.call(next,'schedule',secret)).status,'not-due');
  assert.equal((await f.call(next,'previewCopy',now+2*fiveHours,secret)).afterPendingLiquidPaise,amount);
});

test('half-monthly 15th checkpoint, toggle and month-transition permanent promotion',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
  await f.call(p,'stopSchedule');
  let st=await f.call(p,'vaultStatus');
  assert.equal(st.halfMonthlyEnabled,true);
  assert.deepEqual(Object.keys(st.halfMonthlyMonths),[]);
  // १५ डिसेंबर (IST) रोजी बदल नसला तरी half-monthly checkpoint नोंदवला जातो.
  const dec15=Date.UTC(2026,11,15,6,0,0);
  await p.clock.setFixedTime(new Date(dec15));
  assert.equal((await f.call(p,'schedule',secret)).status,'unchanged');
  await f.call(p,'stopSchedule');
  st=await f.call(p,'vaultStatus');
  assert.equal(st.halfMonthlyMonths['2026-12'].time,now);
  // जानेवारी २०२७ मध्ये प्रवेश करताच डिसेंबरची पडताळलेली प्रत monthly-permanent होते.
  await f.call(p,'commit',initial.anchor,'dec-pay',0n);
  const dec20=Date.UTC(2026,11,31,6,0,0);
  await p.clock.setFixedTime(new Date(dec20));
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
  await f.call(p,'stopSchedule');
  const jan01=Date.UTC(2027,0,1,6,0,0);
  await p.clock.setFixedTime(new Date(jan01));
  assert.equal((await f.call(p,'schedule',secret)).status,'unchanged');
  await f.call(p,'stopSchedule');
  st=await f.call(p,'vaultStatus');
  assert.equal(st.permanentMonths['2026-12'].time,dec20);
  assert.equal(st.permanentMonths['2026-12'].pendingEvents,0);
  // half-monthly बंद केल्यावर १५ जानेवारीला checkpoint तयार होत नाही.
  await assert.rejects(f.call(p,'configureRetention',secret,false,false),/CRITICAL_DENIED/);
  await f.call(p,'configureRetention',secret,false);
  const jan15=Date.UTC(2027,0,15,6,0,0);
  await p.clock.setFixedTime(new Date(jan15));
  assert.equal((await f.call(p,'schedule',secret)).status,'unchanged');
  await f.call(p,'stopSchedule');
  st=await f.call(p,'vaultStatus');
  assert.equal(st.halfMonthlyEnabled,false);
  assert.equal(st.halfMonthlyMonths['2027-01'],undefined);
});

test('pending event blocks automatic promotion and unsafe monthly prune',async t=>{
  const {f,p,initial,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await f.call(p,'failNext','replace');
  await assert.rejects(f.call(p,'commit',initial.anchor),/TEST_INTERRUPTED/);
  const dec20=Date.UTC(2026,11,20,6,0,0);
  await p.clock.setFixedTime(new Date(dec20));
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
  await f.call(p,'stopSchedule');
  const jan02=Date.UTC(2027,0,2,6,0,0);
  await p.clock.setFixedTime(new Date(jan02));
  assert.equal((await f.call(p,'schedule',secret)).status,'unchanged');
  await f.call(p,'stopSchedule');
  const st=await f.call(p,'vaultStatus');
  assert.equal(st.permanentMonths['2026-12'],undefined);
  await assert.rejects(f.call(p,'pruneMonth',secret,'2026-12'),/VAULT_PERMANENT_REQUIRED/);
  await assert.rejects(f.call(p,'finalizeMonth',secret,'2026-12',true),/VAULT_PENDING_UNSAFE/);
  assert.deepEqual(await f.call(p,'listCopies'),[dec20,start+1000]);
});

test('verified monthly-permanent allows safe pruning while preserving emergency, manual and other months',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
  await f.call(p,'stopSchedule');
  const r1=await f.call(p,'commit',initial.anchor,'p1',0n);
  const dec10=Date.UTC(2026,11,10,6,0,0);
  await p.clock.setFixedTime(new Date(dec10));
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
  await f.call(p,'stopSchedule');
  const emerg=await f.call(p,'saveProtectedCopy',secret,'emergency');
  const manual=await f.call(p,'saveProtectedCopy',secret,'manual');
  const dec25=Date.UTC(2026,11,25,6,0,0);
  await p.clock.setFixedTime(new Date(dec25));
  await f.call(p,'commit',r1.anchor,'p2',1n);
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
  await f.call(p,'stopSchedule');
  // नवीन महिन्यातील प्रत सेव्ह झाल्यावर डिसेंबरची जुनी working व half-monthly प्रत मोकळी होते.
  const jan05=Date.UTC(2026,11,31,6,0,0);
  await p.clock.setFixedTime(new Date(jan05));
  assert.equal((await f.call(p,'schedule',secret)).status,'unchanged');
  await f.call(p,'stopSchedule');
  const finalized=await f.call(p,'finalizeMonth',secret,'2026-12',false);
  // बनावट प्रत असल्यास prune अयशस्वी होऊन काहीही हटवले जात नाही.
  await f.call(p,'tamperVaultCopy',finalized.time);
  await assert.rejects(f.call(p,'pruneMonth',secret,'2026-12'),/VAULT_INTEGRITY/);
  assert.equal((await f.call(p,'listCopies')).includes(now),true);
  // नवीन अस्सल monthly-permanent तयार करून साफसफाई करा.
  const cleanFinal=await f.call(p,'finalizeMonth',secret,'2026-12',true);
  assert.deepEqual(cleanFinal.deletedTimes.sort(),[now,dec10].sort());
  const remaining=await f.call(p,'listCopies');
  assert.equal(remaining.includes(cleanFinal.time),true);
  assert.equal(remaining.includes(emerg.time),true);
  assert.equal(remaining.includes(manual.time),true);
  assert.equal(remaining.includes(dec25),true);
  assert.equal((await f.call(p,'previewCopy',cleanFinal.time,secret)).confirmedEvents,2);
  assert.equal((await f.call(p,'previewCopy',emerg.time,secret)).confirmedEvents,1);
});

test('Drive plan integrates verified local archive with owner export permit',async t=>{
  const {f,p,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  const [time]=await f.call(p,'listCopies');
  await assert.rejects(f.call(p,'driveCopy',time,'0'.repeat(64)),/OperationError|decrypt/);
  await assert.rejects(f.call(p,'driveCopy',time,secret,false),/CRITICAL_DENIED/);
  const result=await f.call(p,'driveCopy',time,secret);
  assert.equal(result.fileId,'demo-file');
  assert.equal(result.sent,1);
  assert.match(result.fingerprint,/^[a-f0-9]{64}$/);
  assert.deepEqual(await f.call(p,'listCopies'),[time]);
});

test('Drive intent is committed across tabs and same ID is reused after reload',async t=>{
  const {f,p,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  const [time]=await f.call(p,'listCopies');
  const b=await f.open();
  const [a1,b1]=await Promise.all([f.call(p,'prepareDrive',time,secret,'reserved-A'),
    f.call(b,'prepareDrive',time,secret,'reserved-B')]);
  assert.equal(a1.fileId,b1.fileId);
  assert.equal(a1.digest,b1.digest);
  assert.equal(a1.receipt.status,'pending');
  assert.equal(await f.call(p,'driveSends'),0);
  await assert.rejects(f.call(p,'uploadDrive',false),/CRITICAL_DENIED/);
  assert.equal((await f.call(b,'driveStatus',time)).status,'pending');
  await p.close();await b.close();
  const c=await f.open(),r=await f.call(c,'prepareDrive',time,secret,'reserved-C');
  assert.equal(r.fileId,a1.fileId);assert.equal(r.reservations,0);
  const out=await f.call(c,'uploadDrive');
  assert.equal(out.receipt.status,'verified');assert.equal(out.fileId,a1.fileId);
  await c.close();
  const d=await f.open();
  assert.deepEqual(await f.call(d,'driveStatus',time),out.receipt);
  const next=await f.call(d,'prepareDrive',time,secret,'reserved-D');
  assert.equal(next.fileId,a1.fileId);assert.equal(next.reservations,0);
  assert.equal((await f.call(d,'uploadDrive')).fileId,a1.fileId);
  await f.call(d,'prepareDrive',time,secret,'reserved-E','lost');
  await assert.rejects(f.call(d,'uploadDrive'),/DRIVE_NETWORK_RECHECK/);
  assert.equal((await f.call(d,'driveStatus',time)).status,'pending');
});

test('lost response and invalid receipt never switch ID; scope and conflict checked',async t=>{
  const {f,p,secret,now}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  assert.equal(await f.call(p,'driveStatus',now),null);
  await f.call(p,'prepareDrive',now,secret,'first-id','lost');
  await assert.rejects(f.call(p,'uploadDrive'),/DRIVE_NETWORK_RECHECK/);
  assert.equal((await f.call(p,'driveStatus',now)).status,'pending');
  const next=await f.call(p,'prepareDrive',now,secret,'second-id','bad');
  assert.equal(next.fileId,'first-id');
  await assert.rejects(f.call(p,'uploadDrive'),/DRIVE_RECEIPT_INVALID/);
  assert.equal((await f.call(p,'driveStatus',now)).status,'pending');
  await assert.rejects(f.call(p,'prepareDrive',now,secret,'second-id','ok','different-id'),/DRIVE_INTENT_CONFLICT/);
  const another={accountId:'other-account',rootId:'other-root',folderId:'other-folder'};
  assert.equal(await f.call(p,'driveStatus',now,another),null);
  const separate=await f.call(p,'prepareDrive',now,secret,'other-id','ok',undefined,another);
  assert.equal(separate.fileId,'other-id');
  assert.equal((await f.call(p,'driveStatus',now)).fileId,'first-id');
  const other=await f.open({owner:'other'});
  await assert.rejects(f.call(other,'driveStatus',now),/VAULT_INTEGRITY/);
  await f.call(p,'prepareDrive',now,secret,'not-used');
  await f.call(p,'corruptDriveIntent',now);
  await assert.rejects(f.call(p,'uploadDrive'),/DRIVE_JOURNAL_INTEGRITY/);
  assert.equal(await f.call(p,'driveSends'),2);
  await assert.rejects(f.call(p,'prepareDrive',now,secret,'not-used'),/DRIVE_JOURNAL_INTEGRITY/);
});

test('pending Drive copy survives month cleanup until its remote receipt is verified',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await f.call(p,'prepareDrive',now,secret,'reserved-pending','lost');
  await assert.rejects(f.call(p,'uploadDrive'),/DRIVE_NETWORK_RECHECK/);
  await f.call(p,'commit',initial.anchor);
  await p.clock.setFixedTime(new Date(now+fiveHours));
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await p.clock.setFixedTime(new Date(Date.UTC(2026,11,31,6,0,0)));
  const final=await f.call(p,'finalizeMonth',secret,'2026-12',true);
  assert(!final.deletedTimes.includes(now));
  assert((await f.call(p,'listCopies')).includes(now));
  const retry=await f.call(p,'prepareDrive',now,secret,'unused-id');
  assert.equal(retry.fileId,'reserved-pending');
  await f.call(p,'uploadDrive');
  const pruned=await f.call(p,'pruneMonth',secret,'2026-12');
  assert(pruned.deletedTimes.includes(now));
  assert(!(await f.call(p,'listCopies')).includes(now));
});

test('failed intent or receipt transaction never loses the retry ID or reports success',async t=>{
  const {f,p,now,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await f.call(p,'prepareDrive',now,secret,'recover-id');
  await f.call(p,'failVaultWrite');
  await assert.rejects(f.call(p,'uploadDrive'),/VAULT_ABORT|AbortError/);
  assert.equal(await f.call(p,'driveSends'),0);
  assert.equal((await f.call(p,'driveStatus',now)).status,'pending');
  await f.call(p,'prepareDrive',now,secret,'unused-id','receipt-fail');
  await assert.rejects(f.call(p,'uploadDrive'),/VAULT_ABORT|AbortError/);
  assert.equal(await f.call(p,'driveSends'),1);
  assert.equal((await f.call(p,'driveStatus',now)).fileId,'recover-id');
  assert.equal((await f.call(p,'driveStatus',now)).status,'pending');
  const retry=await f.call(p,'prepareDrive',now,secret,'another-id');
  assert.equal(retry.fileId,'recover-id');
  assert.equal((await f.call(p,'uploadDrive')).receipt.status,'verified');
});

test('mid-month backup cannot be labelled final or used for destructive cleanup',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await assert.rejects(f.call(p,'finalizeMonth',secret,'2026-12',true),/VAULT_MONTH_END_REQUIRED/);
  await f.call(p,'commit',initial.anchor);
  const dec20=Date.UTC(2026,11,20,6,0,0);
  await p.clock.setFixedTime(new Date(dec20));
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await p.clock.setFixedTime(new Date(Date.UTC(2027,0,1,6,0,0)));
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  assert.equal((await f.call(p,'vaultStatus')).permanentMonths['2026-12'],undefined);
  await assert.rejects(f.call(p,'finalizeMonth',secret,'2026-12',true),/VAULT_MONTH_END_REQUIRED/);
  await assert.rejects(f.call(p,'pruneMonth',secret,'2026-12'),/VAULT_PERMANENT_REQUIRED/);
  assert.deepEqual(await f.call(p,'listCopies'),[dec20,now]);
});

test('a valid encrypted divergent history is retained during month-end cleanup',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  const branchName=f.data.name+'-branch',branch=await f.open({name:branchName});
  await branch.clock.setFixedTime(new Date(now));
  const first=await f.call(branch,'initialize');
  await f.call(branch,'commit',first.anchor,'divergent');
  await f.call(branch,'schedule',secret);await f.call(branch,'stopSchedule');
  const [branchTime]=await f.call(branch,'listCopies');
  const divergentTime=now+1;
  // वेगळ्या वैध history ची encrypted प्रत synthetic vault मध्ये ठेवून cleanup तपासणे.
  await p.evaluate(async ({branchName,name,branchTime,divergentTime})=>{
    const open=n=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('vyaj-backups:'+n,1);
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    const src=await open(branchName),dst=await open(name);
    try{
      const copy=await new Promise((resolve,reject)=>{
        const req=src.transaction('copies').objectStore('copies').get(['demo','ledger',branchTime]);
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      await new Promise((resolve,reject)=>{
        const tx=dst.transaction('copies','readwrite');
        tx.objectStore('copies').add(copy,['demo','ledger',divergentTime]);
        tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
      });
    }finally{src.close();dst.close();}
  },{branchName,name:f.data.name,branchTime,divergentTime});
  await f.call(p,'commit',initial.anchor,'original');
  await p.clock.setFixedTime(new Date(Date.UTC(2026,11,31,6,0,0)));
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  const final=await f.call(p,'finalizeMonth',secret,'2026-12',true);
  assert(final.deletedTimes.includes(now));
  assert(!final.deletedTimes.includes(divergentTime));
  assert((await f.call(p,'listCopies')).includes(divergentTime));
});

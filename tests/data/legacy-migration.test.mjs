import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {decryptLegacyBackupEnvelope,legacyRupeesToPaise,planLegacyMigration} from '../../packages/data/src/legacy-migration.mjs';

async function sealLegacyV16(payload,passphrase){
  const json=JSON.stringify(payload);
  const salt=randomBytes(16),iv=randomBytes(12);
  const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(passphrase),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:150000},base,{name:'AES-GCM',length:256},false,['encrypt']);
  const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(json)));
  return {
    v:16,app:'VyajInfinityX',
    sha256:createHash('sha256').update(json,'utf8').digest('hex'),
    salt:salt.toString('base64'),
    iv:iv.toString('base64'),
    data:Buffer.from(cipher).toString('base64')
  };
}

test('decrypts valid v16 legacy envelope and rejects wrong passphrase or tampered checksum',async()=>{
  const sample={ownerUid:'demo-owner',format:3,borrowers:[],udhaari:[],cashbook:{entries:[]},statements:[]};
  const env=await sealLegacyV16(sample,'secret-pass-123');
  const out=await decryptLegacyBackupEnvelope(env,'secret-pass-123');
  assert.equal(out.formatVersion,16);
  assert.deepEqual(out.payload,sample);
  await assert.rejects(decryptLegacyBackupEnvelope(env,'wrong-pass-123'));
  await assert.rejects(decryptLegacyBackupEnvelope({...env,sha256:'0'.repeat(64)},'secret-pass-123'),/LEGACY_ENVELOPE_CHECKSUM/);
});

test('strict legacy decimal parser rejects malformed strings instead of coercing to zero',()=>{
  assert.equal(legacyRupeesToPaise('₹ 50,000.50'),5000050n);
  assert.equal(legacyRupeesToPaise(125.25),12525n);
  assert.throws(()=>legacyRupeesToPaise('abc'),/INVALID_DECIMAL/);
  assert.throws(()=>legacyRupeesToPaise(Number.NaN),/INVALID_NUMBER/);
  assert.throws(()=>legacyRupeesToPaise(null),/UNSUPPORTED_MONEY/);
});

test('plans valid migration, repairs UTC-to-IST dates, preserves shared phones and distinguishes closed vs unclosed archives',async()=>{
  const image={
    ownerUid:'demo-owner',
    format:3,
    borrowers:[
      {
        id:'b1',name:'रमेश',mobile:'9876543210',principal:45000,originalPrincipal:50000,rate:2,startYm:'2026-01',
        extraPrincipals:[{date:'2026-03-31T19:00:00.000Z',ym:'2026-03',amount:5000,note:'topup'}],
        paymentHistory:[{id:'p1',txId:'tx-1',date:'2026-02-05',ym:'2026-02',amount:1000,mode:'UPI'}],
        paymentIds:{'tx-1':true},
        v16AdvanceWallet:{balancePaise:'25000',balance:250}
      },
      {
        id:'b2',name:'सुरेश',mobile:'9876543210',principal:10000,rate:2,startYm:'2026-02',accountStatus:'closed'
      }
    ],
    udhaari:[{id:'u1',name:'महेश',amount:3000,paidAmount:1200,status:'partial',givenDate:'2026-02-10'}],
    cashbook:{entries:[{id:'c1',date:'2026-02-05',ym:'2026-02',type:'in',amount:1000,mode:'UPI',note:'interest'}]},
    statements:[
      {ym:'2026-01',closed:true,archivedAt:'2026-02-01T00:00:00Z',records:[{id:'b1'}]},
      {ym:'2026-02',archivedAt:'2026-03-01T00:00:00Z',records:[{id:'b1'}]}
    ],
    documents:[{borrowerId:'b1',doc:{docName:'Aadhar'}}]
  };
  const plan=await planLegacyMigration(image,{expectedOwnerUid:'demo-owner'});
  assert.equal(plan.ok,true);
  assert.equal(plan.summary.borrowers,2);
  assert.equal(plan.summary.closedAccounts,1);
  assert.equal(plan.summary.totalPrincipalPaise,4500000n);
  assert.equal(plan.summary.totalWalletPaise,25000n);
  assert.equal(plan.summary.totalUdhaariRemainingPaise,180000n);
  assert.equal(plan.summary.closedMonths,1);
  assert.equal(plan.summary.unclosedArchives,1);
  // b1 चे UTC तारीख 2026-03-31T19:00Z ही IST मध्ये 2026-04-01 होते.
  assert.equal(plan.normalized.borrowers[0].extraPrincipals[0].date,'2026-04-01');
  assert.ok(plan.warnings.some(w=>w.includes('UTC_IST_MONTH_SHIFT:b1.extraPrincipals[0]')));
  // b2 साठी originalPrincipal नसल्याने fallback पण warning नोंदवले जाते.
  assert.equal(plan.normalized.borrowers[1].openingPrincipalSource,'fallback_current');
  assert.ok(plan.warnings.includes('MISSING_ORIGINAL_PRINCIPAL:b2'));
  assert.ok(plan.warnings.includes('UNCLOSED_ARCHIVE_SNAPSHOT:2026-02'));
});

test('fails closed on owner mismatch, duplicate IDs, negative wallet or overpaid udhaari',async()=>{
  const bad={
    ownerUid:'other',format:3,
    borrowers:[
      {id:'b1',principal:'bad',v16AdvanceWallet:{balancePaise:'-10'}},
      {id:'b1',principal:100,paymentHistory:[{id:'p1',txId:'dup',date:'2026-01-01',amount:10},{id:'p2',txId:'dup',date:'2026-01-02',amount:10}]}
    ],
    udhaari:[{id:'u1',amount:100,paidAmount:200,status:'partial'}]
  };
  await assert.rejects(planLegacyMigration(bad,{expectedOwnerUid:'demo-owner'}),/MIGRATION_OWNER_MISMATCH/);
  const res=await planLegacyMigration(bad);
  assert.equal(res.ok,false);
  assert.equal(res.normalized,null);
  assert.ok(res.errors.includes('DUPLICATE_BORROWER_ID:b1'));
  assert.ok(res.errors.includes('NEGATIVE_WALLET:b1'));
  assert.ok(res.errors.includes('DUPLICATE_PAYMENT_TX:b1:dup'));
  assert.ok(res.errors.includes('UDHAARI_OVERPAID:u1'));
});

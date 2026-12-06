import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDecipheriv,hkdfSync} from 'node:crypto';
import {createBackupRecoveryKey,deriveRestoreLedgerKey,openArchive,sealArchive} from '../../packages/backup/src/browser-archive.mjs';
import {createBrowserLedgerBackup} from '../../packages/data/src/browser-ledger-backup.mjs';
import {OwnerSessionGate} from '../../packages/security/src/owner-session.mjs';

const owner='demo',stream='ledger';
const base={version:1,owner,stream,createdBusinessDate:'2026-12-05',status:'confirmed',
  headRevision:0,headAnchor:'0'.repeat(64),pendingAnchor:null,log:[]};

test('archive header and ciphertext independently decrypt with Node crypto',async()=>{
  const secret=createBackupRecoveryKey(),{file}=await sealArchive(base,secret),bytes=Buffer.from(await file.arrayBuffer());
  const header=bytes.subarray(0,36);
  const key=hkdfSync('sha256',Buffer.from(secret,'hex'),header.subarray(8,24),
    Buffer.from(JSON.stringify(['vyaj-backup',1,'archive',owner,stream])),32);
  const decrypt=createDecipheriv('aes-256-gcm',key,header.subarray(24));
  decrypt.setAAD(header);decrypt.setAuthTag(bytes.subarray(-16));
  assert.deepEqual(JSON.parse(Buffer.concat([decrypt.update(bytes.subarray(36,-16)),decrypt.final()])),base);
  const restored=await deriveRestoreLedgerKey(file,secret,owner,stream);
  assert.equal(restored.extractable,false);
  await assert.rejects(crypto.subtle.decrypt({name:'AES-GCM',iv:header.subarray(24),additionalData:header},
    restored,bytes.subarray(36)),/OperationError/);
});

test('file size and version bounds are checked before decryption',async()=>{
  const secret=createBackupRecoveryKey(),{file}=await sealArchive(base,secret);
  const bytes=new Uint8Array(await file.arrayBuffer());bytes[0]^=1;
  await assert.rejects(openArchive(new Blob([bytes]),secret,owner,stream),/BACKUP_VERSION/);
  for(const size of [0,35,9*1024*1024]){
    await assert.rejects(openArchive(new Blob([new Uint8Array(size)]),secret,owner,stream),/BACKUP_SIZE/);
  }
  await assert.rejects(openArchive(file,'123456',owner,stream),/BACKUP_KEY_FORMAT/);
  const second=await sealArchive(base,secret);
  assert.notDeepEqual(await file.arrayBuffer(),await second.file.arrayBuffer());
});

test('authenticated but invalid manifests and invalid financial history cannot reach storage',async()=>{
  const gate=new OwnerSessionGate(owner),session=gate.unlock(owner);
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const backup=createBrowserLedgerBackup({name:'test',owner,stream,gate,session,key});
  const secret=createBackupRecoveryKey();
  for(const [changes,reason] of [
    [{version:2},/BACKUP_MANIFEST/],[{extra:true},/BACKUP_MANIFEST/],
    [{createdBusinessDate:'2026-02-30'},/DATE_RANGE/],[{headRevision:1},/BACKUP_WATERMARK/],
    [{pendingAnchor:'1'.repeat(64)},/BACKUP_WATERMARK/],
    [{status:'awaiting-write'},/BACKUP_WATERMARK/],
    [{log:['{}'],headRevision:1},/EVENT|ID|WIRE|DATE|FIELD/],
    [{log:Array(65).fill('{}'),status:'candidate-observed',pendingAnchor:'1'.repeat(64)},/BACKUP_WATERMARK/]
  ]){
    const {file}=await sealArchive({...base,...changes},secret);
    await assert.rejects(backup.previewRestore(file,secret),reason);
  }
});

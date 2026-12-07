import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBackupRecoveryKey,openArchive,sealArchive} from '../../packages/backup/src/browser-archive.mjs';
import {createDriveBackupClient} from '../../packages/backup/src/drive-backup-client.mjs';

function makeMockDrive(){
  let seq=1;
  const files=new Map();
  const fetchImpl=async(url,init={})=>{
    const method=(init.method??'GET').toUpperCase();
    assert.equal(init.headers?.Authorization,'Bearer tok_demo_123456');
    const u=new URL(url);
    if(u.pathname==='/drive/v3/files'&&method==='GET'){
      const q=u.searchParams.get('q')??'';
      const out=[];
      for(const f of files.values()){
        if(f.trashed)continue;
        if(q.includes("mimeType = 'application/vnd.google-apps.folder'")&&f.mimeType!=='application/vnd.google-apps.folder')continue;
        const nameMatch=q.match(/name = '([^']+)'/);
        if(nameMatch&&f.name!==nameMatch[1])continue;
        const parentMatch=q.match(/'([^']+)' in parents/);
        if(parentMatch&&!(f.parents??[]).includes(parentMatch[1]))continue;
        const monthMatch=q.match(/key='vyajMonth' and value='([^']+)'/);
        if(monthMatch&&f.appProperties?.vyajMonth!==monthMatch[1])continue;
        out.push({id:f.id,name:f.name,size:String(f.blob?.size??0),appProperties:f.appProperties});
      }
      return new Response(JSON.stringify({files:out}),{status:200});
    }
    if(u.pathname==='/drive/v3/files'&&method==='POST'){
      const meta=JSON.parse(init.body);
      const id=`drv_${seq++}`;
      files.set(id,{id,...meta,trashed:false});
      return new Response(JSON.stringify({id,name:meta.name}),{status:200});
    }
    if(u.pathname==='/upload/drive/v3/files'&&method==='POST'){
      const raw=Buffer.from(await init.body.arrayBuffer());
      const str=raw.toString('latin1');
      const boundary=init.headers['Content-Type'].split('boundary=')[1];
      const parts=str.split(`--${boundary}`);
      const jsonStart=parts[1].indexOf('\r\n\r\n')+4;
      const meta=JSON.parse(Buffer.from(parts[1].slice(jsonStart,parts[1].lastIndexOf('\r\n')),'latin1').toString('utf8'));
      const binStart=parts[2].indexOf('\r\n\r\n')+4;
      const bin=Buffer.from(parts[2].slice(binStart,parts[2].lastIndexOf('\r\n')),'latin1');
      const id=`file_${seq++}`;
      files.set(id,{id,...meta,blob:new Blob([bin]),trashed:false});
      return new Response(JSON.stringify({id,name:meta.name,size:String(bin.length),appProperties:meta.appProperties}),{status:200});
    }
    const itemMatch=u.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if(itemMatch){
      const f=files.get(decodeURIComponent(itemMatch[1]));
      if(!f)return new Response('Not found',{status:404});
      if(method==='DELETE'){files.delete(f.id);return new Response(null,{status:204});}
      if(u.searchParams.get('alt')==='media')return new Response(f.blob,{status:200});
      return new Response(JSON.stringify({id:f.id,name:f.name,size:String(f.blob?.size??0),appProperties:f.appProperties}),{status:200});
    }
    return new Response('Unhandled',{status:500});
  };
  return {files,fetchImpl};
}

test('creates Drive backup folders, uploads verified VYAJBKP1 copy and prunes only after permanent verification',async()=>{
  const secret=createBackupRecoveryKey();
  const payloadConfirmed={version:1,owner:'demo',stream:'ledger',createdBusinessDate:'2026-12-31',status:'confirmed',headRevision:0,headAnchor:'0'.repeat(64),pendingAnchor:null,log:[]};
  const payloadPending={...payloadConfirmed,status:'awaiting-write',pendingAnchor:'1'.repeat(64)};
  const confirmedArc=await sealArchive(payloadConfirmed,secret);
  const pendingArc=await sealArchive(payloadPending,secret);

  const mock=makeMockDrive();
  const client=createDriveBackupClient({
    getAccessToken:async()=>'tok_demo_123456',
    fetchImpl:mock.fetchImpl,
    verifyArchive:async(blob,sec)=>{
      const {payload,fingerprint}=await openArchive(blob,sec,'demo','ledger');
      return {fingerprint,summary:{pendingEvents:payload.status==='confirmed'?0:1}};
    }
  });

  const folders=await client.ensureBackupFolders();
  assert.equal(Object.keys(folders.folders).length,6);

  const upTemp1=await client.uploadEncryptedCopy({tier:'latest',month:'2026-12',fileName:'w1.vyaj',file:confirmedArc.file,fingerprint:confirmedArc.fingerprint,owner:'demo',stream:'ledger'});
  const upTemp2=await client.uploadEncryptedCopy({tier:'half-monthly',month:'2026-12',fileName:'h1.vyaj',file:confirmedArc.file,fingerprint:confirmedArc.fingerprint,owner:'demo',stream:'ledger'});
  const upEmerg=await client.uploadEncryptedCopy({tier:'emergency',month:'2026-12',fileName:'e1.vyaj',file:confirmedArc.file,fingerprint:confirmedArc.fingerprint,owner:'demo',stream:'ledger'});
  const upOther=await client.uploadEncryptedCopy({tier:'latest',month:'2027-01',fileName:'jan.vyaj',file:confirmedArc.file,fingerprint:confirmedArc.fingerprint,owner:'demo',stream:'ledger'});

  // कायमस्वरूपी प्रत नसताना prune अपयशी होते.
  await assert.rejects(client.pruneDriveMonth({month:'2026-12',secret}),/DRIVE_PERMANENT_REQUIRED/);

  // pendingEvents > 0 असल्यास prune अपयशी होते.
  const upPendingPerm=await client.uploadEncryptedCopy({tier:'monthly-permanent',month:'2026-12',fileName:'p-bad.vyaj',file:pendingArc.file,fingerprint:pendingArc.fingerprint,owner:'demo',stream:'ledger'});
  await assert.rejects(client.pruneDriveMonth({month:'2026-12',secret}),/DRIVE_PENDING_UNSAFE/);
  mock.files.delete(upPendingPerm.id);

  // अस्सल confirmed monthly-permanent अपलोड करून prune करा.
  const upPerm=await client.uploadEncryptedCopy({tier:'monthly-permanent',month:'2026-12',fileName:'p-ok.vyaj',file:confirmedArc.file,fingerprint:confirmedArc.fingerprint,owner:'demo',stream:'ledger'});
  const pruned=await client.pruneDriveMonth({month:'2026-12',secret,keepLatestFileId:upOther.id});
  assert.deepEqual([...pruned.deletedIds].sort(),[upTemp1.id,upTemp2.id].sort());
  assert.equal(mock.files.has(upPerm.id),true);
  assert.equal(mock.files.has(upEmerg.id),true);
  assert.equal(mock.files.has(upOther.id),true);

  // बनावट header असलेली फाइल upload होऊ देत नाही.
  await assert.rejects(client.uploadEncryptedCopy({tier:'manual',month:'2026-12',fileName:'bad.vyaj',file:new Blob([new Uint8Array(64)]),fingerprint:'0'.repeat(64)}),/DRIVE_ARCHIVE_HEADER/);
});

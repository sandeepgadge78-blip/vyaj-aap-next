import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoDriveTransport,prepareDemoDriveUpload} from '../../packages/backup/src/drive-demo-upload.mjs';
import {createBackupRecoveryKey,sealArchive} from '../../packages/backup/src/browser-archive.mjs';
import {AppLockController} from '../../packages/security/src/app-lock.mjs';

const root='root123',folder='demo123',account='account123',id='file123';
const folderMime='application/vnd.google-apps.folder';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
async function setup(options={}){
  const owner='demo',stream='ledger',secret=createBackupRecoveryKey();
  const archive=await sealArchive({owner,stream,log:['synthetic-only']},secret);
  let calls=[],saved=null,bytes=null,uploadCount=0,loseResponse=options.loseResponse;
  const gate=new AppLockController({owner,verifyOwner:async()=>owner,verifyPin:async pin=>pin==='123456'});
  await gate.authenticate();const session=await gate.unlock('123456');
  const meta=(folderId,name,parents)=>({id:folderId,name,parents,mimeType:folderMime,
    ownedByMe:true,shared:false,trashed:false,capabilities:{canAddChildren:true}});
  const request=async(url,init)=>{
    const u=new URL(url);calls.push({url,method:init.method});
    assert.equal(init.headers.Authorization,'Bearer synthetic-token');
    assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
    assert.equal(u.origin,'https://www.googleapis.com');
    if(u.pathname.endsWith('/about'))return json({user:{permissionId:options.wrongAccount?'wrong':account}});
    if(u.pathname.endsWith('/files/'+root))return json(meta(root,'VYAJ INFINITY X — BACKUP',[]));
    if(u.pathname.endsWith('/files/'+folder))return json({...meta(folder,'00-DEMO',[root]),...options.badFolder});
    if(u.pathname.endsWith('/generateIds'))return json({ids:[id]});
    if(u.pathname==='/drive/v3/files'){
      if(options.incomplete)return json({files:[],incompleteSearch:true});
      if(options.duplicate&&saved)return json({files:[saved,{...saved,id:'another-id'}]});
      return json({files:saved?[saved]:[]});
    }
    if(u.pathname.endsWith('/files/'+id)){
      if(u.searchParams.get('alt')==='media'){
        if(options.lockReadback)gate.lock();
        return new Response(options.corrupt?new Uint8Array(bytes.length):options.oversize?new Uint8Array(bytes.length+1):bytes);
      }
      if(options.conflict)return json({...saved,id,name:'foreign'});
      if(!saved)return json({},404);
      return json(saved);
    }
    if(u.pathname==='/upload/drive/v3/files'){
      uploadCount++;
      assert.equal(init.method,'POST');assert.equal(u.searchParams.get('uploadType'),'multipart');
      const b=init.headers['Content-Type'].split('boundary=')[1];
      const raw=Buffer.from(await init.body.arrayBuffer());
      const starts=Buffer.from('--'+b+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n');
      const middle=Buffer.from('\r\n--'+b+'\r\nContent-Type: application/octet-stream\r\n\r\n');
      const end=Buffer.from('\r\n--'+b+'--\r\n');
      assert.deepEqual(raw.subarray(0,starts.length),starts);
      const m=raw.indexOf(middle);
      const metadata=JSON.parse(raw.subarray(starts.length,m).toString());
      bytes=raw.subarray(m+middle.length,raw.length-end.length);
      assert.deepEqual(bytes,Buffer.from(await archive.file.arrayBuffer()));
      assert.equal(raw.includes(secret),false);
      assert.equal(metadata.id,id);assert.deepEqual(metadata.parents,[folder]);
      assert.deepEqual(Object.keys(metadata.appProperties).sort(),['vyajFingerprint','vyajFormat']);
      saved={...metadata,ownedByMe:true,shared:false,trashed:false,size:String(bytes.length)};
      if(loseResponse){loseResponse=false;throw new Error('NETWORK');}
      if(options.lockUpload)gate.lock();
      return json({id},options.createConflict?409:200);
    }
    assert.fail('unexpected request '+u.pathname);
  };
  const transport=createDemoDriveTransport({request,getAccessToken:async()=> 'synthetic-token',accountId:account,rootId:root,folderId:folder});
  const prepare=(fileId,changes={})=>prepareDemoDriveUpload({transport,gate,session,owner,stream,...archive,fileId,...changes});
  const permit=plan=>gate.authorizeCritical(session,'export',plan.digest,'123456');
  return {archive,gate,session,prepare,permit,calls,uploads:()=>uploadCount};
}
test('only encrypted bytes upload after export permit, remote readback verified',async()=>{
  const x=await setup(),p=await x.prepare();
  assert.equal(p.fileId,id);assert.equal(x.uploads(),0);
  await assert.rejects(p.upload({}),/CRITICAL_DENIED/);
  assert.equal(x.uploads(),0);
  const out=await p.upload(await x.permit(p));
  assert.deepEqual(out,{status:'verified',fileId:id,fingerprint:x.archive.fingerprint,bytes:x.archive.file.size});
  assert.equal(x.uploads(),1);
  await assert.rejects(p.upload({}),/CRITICAL_DENIED/);
});
test('lost response can be rechecked after explicit permit without duplicate upload',async()=>{
  const x=await setup({loseResponse:true}),p=await x.prepare();
  await assert.rejects(p.upload(await x.permit(p)),/DRIVE_NETWORK_RECHECK/);
  const retry=await x.prepare(p.fileId);
  assert.equal(retry.digest,p.digest);
  assert.equal((await retry.upload(await x.permit(retry))).status,'verified');
  assert.equal(x.uploads(),1);
});
test('409 create conflict is verified by readback',async()=>{
  const x=await setup({createConflict:true}),p=await x.prepare();
  assert.equal((await p.upload(await x.permit(p))).status,'verified');
  assert.equal(x.uploads(),1);
});
test('wrong account and shared, wrong parent, trash or renamed folder denied before upload',async()=>{
  for(const changes of [{wrongAccount:true},{badFolder:{shared:true}},{badFolder:{parents:['wrong']}},{badFolder:{trashed:true}},{badFolder:{name:'01-Latest'}},{badFolder:{ownedByMe:false}}]){
    const x=await setup(changes);
    await assert.rejects(x.prepare(),/DRIVE_ACCOUNT_DENIED|DRIVE_FOLDER_DENIED/);
    assert.equal(x.uploads(),0);
  }
});
test('tampered local archive or invalid identifiers fail before any network',async()=>{
  const x=await setup();
  await assert.rejects(x.prepare(undefined,{fingerprint:'0'.repeat(64)}),/DRIVE_ARCHIVE_INTEGRITY/);
  await assert.rejects(x.prepare(undefined,{file:new Blob(['plaintext'])}),/DRIVE_ARCHIVE/);
  await assert.rejects(x.prepare('../wrong'),/DRIVE_ID/);
  assert.equal(x.calls.length,0);
});
test('foreign existing file is not overwritten or deleted',async()=>{
  const x=await setup({conflict:true}),p=await x.prepare();
  await assert.rejects(p.upload(await x.permit(p)),/DRIVE_FILE_CONFLICT/);
  assert.equal(x.uploads(),0);
  assert(x.calls.every(c=>c.method==='GET'));
});
test('readback corruption and oversized response never report success',async()=>{
  for(const options of [{corrupt:true},{oversize:true}]){
    const x=await setup(options),p=await x.prepare();
    await assert.rejects(p.upload(await x.permit(p)),/DRIVE_READBACK/);
    assert.equal(x.uploads(),1);
  }
});
test('lock before or during request blocks success, and no subsequent upload after lock',async()=>{
  const x=await setup(),p=await x.prepare(),permit=await x.permit(p);
  x.gate.lock();await assert.rejects(p.upload(permit),/SESSION_DENIED/);
  assert.equal(x.uploads(),0);
  for(const options of [{lockUpload:true},{lockReadback:true}]){
    const y=await setup(options),q=await y.prepare();
    await assert.rejects(q.upload(await y.permit(q)),/SESSION_DENIED/);
    assert.equal(y.uploads(),1);
  }
});
test('permit bound to fingerprint and file ID; vault closure interrupts action',async()=>{
  const x=await setup(),p=await x.prepare(),q=await x.prepare(id+'2');
  assert.notEqual(p.digest,q.digest);
  await assert.rejects(q.upload(await x.permit(p)),/CRITICAL_DENIED/);
  let open=true;
  const z=await x.prepare(id,{assertCurrent:()=>{if(!open)throw new Error('VAULT_CLOSED');}});
  const permit=await x.permit(z);open=false;
  await assert.rejects(z.upload(permit),/VAULT_CLOSED/);
  assert.equal(x.uploads(),0);
});

test('remote fingerprint discovery reuses existing verified ID without a fresh upload',async()=>{
  const x=await setup(),p=await x.prepare();
  await p.upload(await x.permit(p));
  const next=await x.prepare();
  assert.equal(next.fileId,p.fileId);
  assert.equal((await next.upload(await x.permit(next))).status,'verified');
  assert.equal(x.uploads(),1);
  assert.equal(x.calls.filter(c=>c.url.includes('generateIds')).length,1);
});
test('incomplete remote search and multiple fingerprint matches fail closed',async()=>{
  const x=await setup({incomplete:true});
  await assert.rejects(x.prepare(),/DRIVE_SEARCH_INCOMPLETE/);
  assert.equal(x.uploads(),0);
  const y=await setup({duplicate:true}),p=await y.prepare();
  await assert.rejects(p.upload(await y.permit(p)),/DRIVE_DUPLICATE_CONFLICT/);
  await assert.rejects(y.prepare(),/DRIVE_DUPLICATE_CONFLICT/);
  assert.equal(y.uploads(),1);
});

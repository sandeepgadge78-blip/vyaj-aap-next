import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDriveFolderManager,DRIVE_ROOT_NAME,DRIVE_FOLDER_NAMES} from '../../packages/backup/src/drive-folder-plan.mjs';
import {AppLockController} from '../../packages/security/src/app-lock.mjs';
const mime='application/vnd.google-apps.folder',json=(data,status=200)=>new Response(JSON.stringify(data),{status});
async function setup(options={}){
  const owner='demo',accountId='account123';
  const gate=new AppLockController({owner,verifyOwner:async()=>owner,verifyPin:async p=>p==='123456'});
  await gate.authenticate();const session=await gate.unlock('123456');
  const folders=new Map();let reserved=0,posts=0,lose=options.lose;
  const add=(id,name,parent,extra={})=>folders.set(id,{id,name,parents:[parent],mimeType:mime,ownedByMe:true,shared:false,
    trashed:false,capabilities:{canAddChildren:true},...extra});
  const request=async(url,init)=>{
    const u=new URL(url);assert.equal(u.origin,'https://www.googleapis.com');assert.equal(init.headers.Authorization,'Bearer fake');
    if(u.pathname.endsWith('/about'))return json({user:{permissionId:options.wrong?'wrong':accountId}});
    if(u.pathname.endsWith('/generateIds'))return json({ids:['folder'+ ++reserved]});
    if(u.pathname==='/drive/v3/files'&&init.method==='POST'){
      posts++;const x=JSON.parse(init.body);assert.equal(x.mimeType,mime);
      if(folders.has(x.id))return json({},409);
      add(x.id,x.name,x.parents[0]);
      if(lose){lose=false;throw Error('lost');}
      return json({id:x.id});
    }
    if(u.pathname==='/drive/v3/files'){
      const q=u.searchParams.get('q'),[,name,parent]=q.match(/name = '([^']+)' and '([^']+)' in parents/);
      const files=[...folders.values()].filter(f=>f.name===name&&f.parents[0]===parent);
      return json({files,incompleteSearch:options.incomplete??false});
    }
    return json(folders.get(u.pathname.split('/').at(-1))??{},folders.has(u.pathname.split('/').at(-1))?200:404);
  };
  const manager=createDriveFolderManager({request,getAccessToken:async()=> 'fake',accountId,gate,session,owner});
  const permit=p=>gate.authorizeCritical(session,'export',p.digest,'123456');
  return {manager,permit,add,folders,posts:()=>posts,reserved:()=>reserved};
}
test('reserve seven IDs, no write before PIN; all six children verified and reused',async()=>{
  const x=await setup(),p=await x.manager.prepare();
  assert.equal(Object.keys(p.manifest.folders).length,6);assert.equal(x.reserved(),7);assert.equal(x.posts(),0);
  await assert.rejects(p.provision({}),/CRITICAL_DENIED/);
  assert.equal(x.posts(),0);
  assert.deepEqual(await p.provision(await x.permit(p)),p.manifest);
  assert.equal(x.posts(),7);assert.equal(x.folders.size,7);
  const retry=await x.manager.prepare();assert.deepEqual(retry.manifest,p.manifest);
  await retry.provision(await x.permit(retry));assert.equal(x.posts(),7);assert.equal(x.reserved(),7);
});
test('lost creation response, resume exact previous manifest with no duplicate folders',async()=>{
  const x=await setup({lose:true}),p=await x.manager.prepare();
  await assert.rejects(p.provision(await x.permit(p)),/DRIVE_FOLDER_RECHECK/);
  const retry=await x.manager.prepare(p.manifest);
  assert.deepEqual(retry.manifest,p.manifest);
  await retry.provision(await x.permit(retry));
  assert.equal(x.posts(),7);assert.equal(x.folders.size,7);
});
test('ambiguous or shared roots, incomplete list, account mismatch and conflicting manifest denied',async()=>{
  for(const options of [{wrong:true},{incomplete:true}]){
    const x=await setup(options);await assert.rejects(x.manager.prepare(),/DRIVE_ACCOUNT_DENIED|DRIVE_FOLDER_LIST/);assert.equal(x.posts(),0);
  }
  const x=await setup();x.add('existing',DRIVE_ROOT_NAME,'root',{shared:true});
  await assert.rejects(x.manager.prepare(),/DRIVE_FOLDER_AMBIGUOUS/);
  const y=await setup();y.add('one',DRIVE_ROOT_NAME,'root');y.add('two',DRIVE_ROOT_NAME,'root');
  await assert.rejects(y.manager.prepare(),/DRIVE_FOLDER_AMBIGUOUS/);
  const z=await setup(),p=await z.manager.prepare();
  z.add('other-root',DRIVE_ROOT_NAME,'root');
  await assert.rejects(p.provision(await z.permit(p)),/DRIVE_FOLDER_CONFLICT/);
  assert.equal(z.posts(),0);
});
test('pinned root reused and existing child never overwritten',async()=>{
  const x=await setup();x.add('existing',DRIVE_ROOT_NAME,'root');x.add('demo',DRIVE_FOLDER_NAMES[0],'existing');
  const p=await x.manager.prepare();assert.equal(p.manifest.rootId,'existing');assert.equal(p.manifest.folders['00-DEMO'],'demo');
  await p.provision(await x.permit(p));assert.equal(x.posts(),5);
});

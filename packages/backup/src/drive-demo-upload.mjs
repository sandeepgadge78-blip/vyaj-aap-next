// Drive ला फक्त encrypted archive पाठवायची; recovery key किंवा ledger metadata पाठवू नये.
const api='https://www.googleapis.com/drive/v3';
const uploadApi='https://www.googleapis.com/upload/drive/v3/files';
const folderMime='application/vnd.google-apps.folder';
const binaryMime='application/octet-stream';
const maxBytes=8*1024*1024+2100;
const encoder=new TextEncoder();
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
const hashOk=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const sha=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));
const fields='id,name,mimeType,parents,ownedByMe,shared,trashed,capabilities(canAddChildren),size,appProperties';
function checkedId(v){if(!idOk(v))throw new Error('DRIVE_ID');return v;}
function query(base,params){const url=new URL(base);for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);return url.toString();}
function verifyFolder(meta,id,name,parent){
  if(meta?.id!==id||meta.name!==name||meta.mimeType!==folderMime||meta.trashed!==false||
     meta.ownedByMe!==true||meta.shared!==false||meta.capabilities?.canAddChildren!==true||
     (parent!==null&&(!Array.isArray(meta.parents)||meta.parents.length!==1||meta.parents[0]!==parent)))
    throw new Error('DRIVE_FOLDER_DENIED');
}
async function checkedArchive(file,fingerprint){
  if(!(file instanceof Blob)||file.size<54||file.size>maxBytes||!hashOk(fingerprint))throw new Error('DRIVE_ARCHIVE');
  const header=new Uint8Array(await file.slice(0,8).arrayBuffer());
  if(new TextDecoder().decode(header)!=='VYAJBKP1'||await sha(await file.arrayBuffer())!==fingerprint)
    throw new Error('DRIVE_ARCHIVE_INTEGRITY');
}
// OAuth token मिळवणारा trusted adapter caller देतो; network केवळ Google Drive endpoints वर.
export function createDemoDriveTransport({request,getAccessToken,accountId,rootId,folderId}){
  if(typeof request!=='function'||typeof getAccessToken!=='function')throw new TypeError('DRIVE_ADAPTER');
  [accountId,rootId,folderId].forEach(checkedId);
  if(rootId===folderId)throw new Error('DRIVE_FOLDER_DENIED');
  const destination=Object.freeze({accountId,rootId,folderId});
  async function call(url,token,guard,{method='GET',body,contentType,allowMissing=false,allowConflict=false}={}){
    guard();
    const headers={Authorization:'Bearer '+token};
    if(contentType)headers['Content-Type']=contentType;
    let res;
    try{res=await request(url,{method,headers,body,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(60000)});}
    catch{throw new Error('DRIVE_NETWORK_RECHECK');}
    guard();
    if(allowMissing&&res.status===404)return null;
    if(allowConflict&&res.status===409)return null;
    if(!res.ok)throw new Error(res.status===401?'DRIVE_REAUTHORIZE':res.status===403?'DRIVE_ACCESS_DENIED':'DRIVE_HTTP_'+res.status);
    return res;
  }
  async function authorized(guard){
    guard();
    const token=await getAccessToken();
    guard();
    if(typeof token!=='string'||token.length<1||token.length>8192||/\s/.test(token))throw new Error('DRIVE_TOKEN');
    const about=await (await call(query(api+'/about',{fields:'user(permissionId)'}),token,guard)).json();
    guard();
    if(about.user?.permissionId!==accountId)throw new Error('DRIVE_ACCOUNT_DENIED');
    const meta=async id=>(await call(query(api+'/files/'+id,{fields}),token,guard)).json();
    verifyFolder(await meta(rootId),rootId,'VYAJ INFINITY X — BACKUP',null);
    verifyFolder(await meta(folderId),folderId,'00-DEMO',rootId);
    guard();
    return token;
  }
  async function findFingerprint(fingerprint,token,guard){
    if(!hashOk(fingerprint))throw new Error('DRIVE_ARCHIVE');
    let pageToken,match=null;
    const seen=new Set();
    for(let i=0;i<20;i++){
      const params={q:"trashed = false and '"+folderId+"' in parents and appProperties has { key='vyajFingerprint' and value='"+fingerprint+"' }",
        spaces:'drive',pageSize:'100',fields:'nextPageToken,incompleteSearch,files('+fields+')'};
      if(pageToken)params.pageToken=pageToken;
      const data=await (await call(query(api+'/files',params),token,guard)).json();guard();
      if(data.incompleteSearch===true||!Array.isArray(data.files)||data.files.length>100)throw new Error('DRIVE_SEARCH_INCOMPLETE');
      for(const f of data.files){
        if(match||!f||!idOk(f.id)||f.id===folderId||f.id===rootId||f.name!=='vyaj-demo-'+fingerprint+'.vyajbkp'||
           f.mimeType!==binaryMime||f.ownedByMe!==true||f.shared!==false||f.trashed!==false||
           !Array.isArray(f.parents)||f.parents.length!==1||f.parents[0]!==folderId||
           f.appProperties?.vyajFormat!=='VYAJBKP1'||f.appProperties?.vyajFingerprint!==fingerprint)
          throw new Error('DRIVE_DUPLICATE_CONFLICT');
        match=f.id;
      }
      if(!data.nextPageToken)return match;
      if(typeof data.nextPageToken!=='string'||data.nextPageToken.length>4096||seen.has(data.nextPageToken))
        throw new Error('DRIVE_SEARCH_INCOMPLETE');
      seen.add(data.nextPageToken);pageToken=data.nextPageToken;
    }
    throw new Error('DRIVE_SEARCH_INCOMPLETE');
  }
  return Object.freeze({
    destination,
    async reserveId(guard,fingerprint){
      const token=await authorized(guard);
      if(fingerprint!==undefined){
        const found=await findFingerprint(fingerprint,token,guard);
        if(found)return found;
      }
      const data=await (await call(query(api+'/files/generateIds',{count:'1',space:'drive',type:'files'}),token,guard)).json();
      guard();
      if(!Array.isArray(data.ids)||data.ids.length!==1)throw new Error('DRIVE_ID');
      return checkedId(data.ids[0]);
    },
    async publish({fileId,file,fingerprint},guard){
      checkedId(fileId);
      if(fileId===rootId||fileId===folderId)throw new Error('DRIVE_ID');
      await checkedArchive(file,fingerprint);
      const token=await authorized(guard);
      const metadata={id:fileId,name:'vyaj-demo-'+fingerprint+'.vyajbkp',mimeType:binaryMime,parents:[folderId],
        appProperties:{vyajFormat:'VYAJBKP1',vyajFingerprint:fingerprint}};
      const getMeta=async()=>{
        const res=await call(query(api+'/files/'+fileId,{fields}),token,guard,{allowMissing:true});
        return res?res.json():null;
      };
      let existing=await getMeta();
      if(!existing){
        const found=await findFingerprint(fingerprint,token,guard);
        if(found&&found!==fileId)throw new Error('DRIVE_DUPLICATE_CONFLICT');
        // Pre-generated ID मुळे उत्तर हरवल्यानंतर त्याच ID नेच पुनर्प्रयत्न करता येतो.
        const boundary='vyaj_'+hex(crypto.getRandomValues(new Uint8Array(24)));
        const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
          JSON.stringify(metadata),'\r\n--'+boundary+'\r\nContent-Type: '+binaryMime+'\r\n\r\n',file,'\r\n--'+boundary+'--\r\n']);
        await call(query(uploadApi,{uploadType:'multipart',fields:'id'}),token,guard,
          {method:'POST',body,contentType:'multipart/related; boundary='+boundary,allowConflict:true});
        existing=await getMeta();
      }
      if(existing?.id!==fileId||existing.name!==metadata.name||existing.mimeType!==binaryMime||
         existing.ownedByMe!==true||existing.shared!==false||existing.trashed!==false||
         !Array.isArray(existing.parents)||existing.parents.length!==1||existing.parents[0]!==folderId||
         existing.size!==String(file.size)||existing.appProperties?.vyajFormat!=='VYAJBKP1'||
         existing.appProperties?.vyajFingerprint!==fingerprint)throw new Error('DRIVE_FILE_CONFLICT');
      const res=await call(query(api+'/files/'+fileId,{alt:'media'}),token,guard);
      // मर्यादित readback: response मोठा किंवा चुकीचा असल्यास पडताळणी अयशस्वीच राहते.
      const reader=res.body?.getReader();
      if(!reader)throw new Error('DRIVE_READBACK');
      const bytes=new Uint8Array(file.size);
      let n=0;
      try{
        for(;;){
          const {done,value}=await reader.read();guard();
          if(done)break;
          if(!(value instanceof Uint8Array)||n+value.length>bytes.length)throw new Error('DRIVE_READBACK');
          bytes.set(value,n);n+=value.length;
        }
      }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
      if(n!==file.size||await sha(bytes)!==fingerprint)throw new Error('DRIVE_READBACK');
      guard();
      const discovered=await findFingerprint(fingerprint,token,guard);
      if(discovered!==fileId)throw new Error('DRIVE_SEARCH_RECHECK');
      return Object.freeze({status:'verified',fileId,fingerprint,bytes:n});
    }
  });
}
// फाइलचे digest, target व retry ID सर्व PIN permit मध्ये बांधलेले आहेत.
export async function prepareDemoDriveUpload({transport,gate,session,owner,stream,file,fingerprint,fileId,assertCurrent}){
  const guard=()=>{gate.assert(session,owner);assertCurrent?.();};
  guard();
  if(typeof transport?.publish!=='function'||typeof transport?.reserveId!=='function')throw new TypeError('DRIVE_ADAPTER');
  await checkedArchive(file,fingerprint);
  const {accountId,rootId,folderId}=transport.destination;
  [accountId,rootId,folderId].forEach(checkedId);
  const target=checkedId(fileId??await transport.reserveId(guard,fingerprint));
  if(target===rootId||target===folderId)throw new Error('DRIVE_ID');
  const approval=await sha(encoder.encode(JSON.stringify(['vyaj-drive-demo-upload',1,owner,stream,accountId,rootId,folderId,target,fingerprint])));
  guard();
  return Object.freeze({digest:approval,fileId:target,fingerprint,destination:transport.destination,
    async upload(permit){
      guard();gate.consumeCritical(session,permit,'export',approval);
      return transport.publish({fileId:target,file,fingerprint},guard);
    }});
}

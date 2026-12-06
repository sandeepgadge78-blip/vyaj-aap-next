const base='https://www.googleapis.com/drive/v3';
const MIME='application/vnd.google-apps.folder';
export const DRIVE_ROOT_NAME='VYAJ INFINITY X — BACKUP';
export const DRIVE_FOLDER_NAMES=Object.freeze(['00-DEMO','01-Latest','02-Half-Monthly','03-Monthly-Permanent','04-Emergency','05-Manual']);
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
const fields='id,name,mimeType,parents,ownedByMe,shared,trashed,capabilities(canAddChildren)';
const url=(path,params={})=>{const out=new URL(base+path);for(const [k,v] of Object.entries(params))out.searchParams.set(k,v);return out.toString();};
const valid=(f,name,parent)=>f&&idOk(f.id)&&f.name===name&&f.mimeType===MIME&&f.ownedByMe===true&&f.shared===false&&f.trashed===false&&
  f.capabilities?.canAddChildren===true&&(parent==='root'||(Array.isArray(f.parents)&&f.parents.length===1&&f.parents[0]===parent));
async function hash(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),x=>x.toString(16).padStart(2,'0')).join('');}
// Folder IDs caller ने सुरक्षितपणे जतन करावेत; ambiguity नंतर नवीन ID वापरू नये.
export function createDriveFolderManager({request,getAccessToken,accountId,gate,session,owner}){
  if(typeof request!=='function'||typeof getAccessToken!=='function'||!idOk(accountId))throw new Error('DRIVE_FOLDER_CONFIG');
  const guard=()=>gate.assert(session,owner);
  async function call(path,params,token,{method='GET',body,conflict=false}={}){
    guard();
    let res;
    try{res=await request(url(path,params),{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});}
    catch{throw new Error('DRIVE_FOLDER_RECHECK');}
    guard();
    if(conflict&&res.status===409)return null;
    if(!res.ok)throw new Error(res.status===401?'DRIVE_REAUTHORIZE':'DRIVE_FOLDER_HTTP_'+res.status);
    const data=await res.json();guard();return data;
  }
  async function authorized(){
    guard();const token=await getAccessToken();guard();
    if(typeof token!=='string'||!token||token.length>8192||/\s/.test(token))throw new Error('DRIVE_TOKEN');
    const info=await call('/about',{fields:'user(permissionId)'},token);
    if(info.user?.permissionId!==accountId)throw new Error('DRIVE_ACCOUNT_DENIED');
    return token;
  }
  async function find(name,parent,token){
    let pageToken,found=null;
    const seen=new Set();
    for(let i=0;i<20;i++){
      const params={q:"trashed = false and name = '"+name+"' and '"+parent+"' in parents",spaces:'drive',pageSize:'100',fields:'nextPageToken,incompleteSearch,files('+fields+')'};
      if(pageToken)params.pageToken=pageToken;
      const data=await call('/files',params,token);
      if(data.incompleteSearch===true||!Array.isArray(data.files)||data.files.length>100)throw new Error('DRIVE_FOLDER_LIST');
      for(const file of data.files){
        if(!valid(file,name,parent)||found)throw new Error('DRIVE_FOLDER_AMBIGUOUS');
        found=file.id;
      }
      if(!data.nextPageToken)return found;
      if(typeof data.nextPageToken!=='string'||data.nextPageToken.length>4096||seen.has(data.nextPageToken))throw new Error('DRIVE_FOLDER_LIST');
      seen.add(data.nextPageToken);pageToken=data.nextPageToken;
    }
    throw new Error('DRIVE_FOLDER_LIST');
  }
  async function reserve(token){
    const d=await call('/files/generateIds',{count:'1',space:'drive',type:'files'},token);
    if(!Array.isArray(d.ids)||d.ids.length!==1||!idOk(d.ids[0]))throw new Error('DRIVE_ID');
    return d.ids[0];
  }
  async function choose(found,supplied,token){
    if(supplied!==undefined&&!idOk(supplied))throw new Error('DRIVE_ID');
    if(found&&supplied!==undefined&&found!==supplied)throw new Error('DRIVE_FOLDER_CONFLICT');
    return found??supplied??await reserve(token);
  }
  async function ensure(name,parent,id,token){
    const existing=await find(name,parent,token);
    if(existing&&existing!==id)throw new Error('DRIVE_FOLDER_CONFLICT');
    if(!existing){
      await call('/files',{fields:'id'},token,{method:'POST',conflict:true,body:{id,name,mimeType:MIME,parents:[parent]}});
    }
    const meta=await call('/files/'+id,{fields},token);
    if(!valid(meta,name,parent)||meta.id!==id)throw new Error('DRIVE_FOLDER_DENIED');
    // त्याच नावाची दुसरी folder दिसल्यास वापरू नये.
    if(await find(name,parent,token)!==id)throw new Error('DRIVE_FOLDER_RECHECK');
  }
  return Object.freeze({async prepare(previous){
    const token=await authorized();
    if(previous!==undefined&&(!previous||previous.accountId!==accountId||!idOk(previous.rootId)||
       !previous.folders||Object.keys(previous.folders).length!==DRIVE_FOLDER_NAMES.length||
       !DRIVE_FOLDER_NAMES.every(n=>idOk(previous.folders[n]))))throw new Error('DRIVE_FOLDER_PLAN');
    const foundRoot=await find(DRIVE_ROOT_NAME,'root',token);
    const rootId=await choose(foundRoot,previous?.rootId,token),folders={};
    for(const name of DRIVE_FOLDER_NAMES){
      const found=foundRoot?await find(name,rootId,token):null;
      folders[name]=await choose(found,previous?.folders[name],token);
    }
    if(new Set([rootId,...Object.values(folders)]).size!==7)throw new Error('DRIVE_FOLDER_PLAN');
    const manifest=Object.freeze({accountId,rootId,folders:Object.freeze(folders)});
    const digest=await hash(['vyaj-drive-folders-v1',owner,manifest]);guard();
    return Object.freeze({manifest,digest,async provision(permit){
      guard();gate.consumeCritical(session,permit,'export',digest);
      const token=await authorized();
      await ensure(DRIVE_ROOT_NAME,'root',rootId,token);
      for(const name of DRIVE_FOLDER_NAMES)await ensure(name,rootId,folders[name],token);
      guard();return manifest;
    }});
  }});
}

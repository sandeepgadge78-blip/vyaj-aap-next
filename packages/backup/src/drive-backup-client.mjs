const ROOT_FOLDER='VYAJ INFINITY X — BACKUP';
const SUBFOLDERS={
  demo:'00-DEMO',
  latest:'01-Latest',
  'half-monthly':'02-Half-Monthly',
  'monthly-permanent':'03-Monthly-Permanent',
  emergency:'04-Emergency',
  manual:'05-Manual'
};
const PROTECTED_TIERS=new Set(['demo','monthly-permanent','emergency','manual']);
const encoder=new TextEncoder();
const magic=encoder.encode('VYAJBKP1');
const isHash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const isMonth=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s);

async function sha256Hex(blob){
  const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
function escapeQuery(value){
  return String(value).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
}
async function driveJson(fetchImpl,url,token,options={}){
  const res=await fetchImpl(url,{
    ...options,
    headers:{Authorization:`Bearer ${token}`,...(options.headers??{})}
  });
  if(!res.ok){
    const errText=await res.text().catch(()=>'');
    throw new Error(`DRIVE_HTTP_${res.status}:${errText.slice(0,120)}`);
  }
  if(res.status===204)return null;
  return res.json();
}

// या client मध्ये कोणताही OAuth client secret नाही; फक्त तात्पुरता user GIS drive.file token वापरला जातो.
export function createDriveBackupClient({getAccessToken,fetchImpl=globalThis.fetch,verifyArchive}){
  if(typeof getAccessToken!=='function')throw new TypeError('DRIVE_TOKEN_PROVIDER');
  if(typeof fetchImpl!=='function')throw new TypeError('DRIVE_FETCH');

  async function token(){
    const tok=await getAccessToken();
    if(typeof tok!=='string'||tok.length<10)throw new Error('DRIVE_TOKEN_MISSING');
    return tok;
  }
  async function findOrCreateFolder(tok,name,parentId=null){
    const qParts=[
      `name = '${escapeQuery(name)}'`,
      "mimeType = 'application/vnd.google-apps.folder'",
      'trashed = false'
    ];
    if(parentId)qParts.push(`'${escapeQuery(parentId)}' in parents`);
    const listUrl=`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(qParts.join(' and '))}&fields=files(id,name)&spaces=drive`;
    const found=await driveJson(fetchImpl,listUrl,tok);
    if(Array.isArray(found?.files)&&found.files.length>0)return found.files[0].id;
    const created=await driveJson(fetchImpl,'https://www.googleapis.com/drive/v3/files?fields=id,name',tok,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        name,
        mimeType:'application/vnd.google-apps.folder',
        ...(parentId?{parents:[parentId]}:{}),
        appProperties:{vyajApp:'infinity-x'}
      })
    });
    if(!created?.id)throw new Error('DRIVE_FOLDER_CREATE');
    return created.id;
  }

  async function ensureBackupFolders(){
    const tok=await token();
    const rootId=await findOrCreateFolder(tok,ROOT_FOLDER,null);
    const folders={};
    for(const [tier,folderName] of Object.entries(SUBFOLDERS)){
      folders[tier]=await findOrCreateFolder(tok,folderName,rootId);
    }
    return Object.freeze({rootId,folders:Object.freeze(folders)});
  }

  async function listTierFiles(tok,folderId,month=null){
    const qParts=[`'${escapeQuery(folderId)}' in parents`,'trashed = false'];
    if(month){
      if(!isMonth(month))throw new RangeError('DRIVE_MONTH');
      qParts.push(`appProperties has { key='vyajMonth' and value='${month}' }`);
    }
    const url=`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(qParts.join(' and '))}&fields=files(id,name,size,appProperties,createdTime)&orderBy=createdTime desc`;
    const res=await driveJson(fetchImpl,url,tok);
    return Array.isArray(res?.files)?res.files:[];
  }

  async function uploadEncryptedCopy({tier,month,fileName,file,fingerprint,owner,stream}){
    if(!Object.hasOwn(SUBFOLDERS,tier))throw new RangeError('DRIVE_TIER');
    if(!isMonth(month))throw new RangeError('DRIVE_MONTH');
    if(typeof fileName!=='string'||!fileName.trim())throw new RangeError('DRIVE_FILENAME');
    if(!(file instanceof Blob)||file.size<magic.length+46)throw new RangeError('DRIVE_FILE');
    const hdr=new Uint8Array(await file.slice(0,magic.length).arrayBuffer());
    if(!magic.every((b,i)=>hdr[i]===b))throw new Error('DRIVE_ARCHIVE_HEADER');
    if(!isHash(fingerprint)||await sha256Hex(file)!==fingerprint)throw new Error('DRIVE_INTEGRITY');

    const {folders}=await ensureBackupFolders();
    const tok=await token();
    const boundary='vyaj_bkp_'+crypto.randomUUID().replace(/-/g,'');
    const metadata=JSON.stringify({
      name:fileName.trim(),
      parents:[folders[tier]],
      mimeType:'application/octet-stream',
      appProperties:{vyajApp:'infinity-x',vyajTier:tier,vyajMonth:month,vyajSha256:fingerprint,vyajOwner:String(owner ?? ''),vyajStream:String(stream ?? '')}
    });
    const body=new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
      file,
      `\r\n--${boundary}--`
    ]);
    const uploaded=await driveJson(fetchImpl,'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,appProperties',tok,{
      method:'POST',
      headers:{'Content-Type':`multipart/related; boundary=${boundary}`},
      body
    });
    if(!uploaded?.id)throw new Error('DRIVE_UPLOAD_MISSING_ID');
    const readback=await driveJson(fetchImpl,`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}?fields=id,name,size,appProperties`,tok);
    if(Number(readback?.size)!==file.size||readback?.appProperties?.vyajSha256!==fingerprint){
      throw new Error('DRIVE_READBACK_MISMATCH');
    }
    return Object.freeze({id:readback.id,name:readback.name,tier,month,size:Number(readback.size),fingerprint});
  }

  async function downloadFile(tok,fileId){
    const res=await fetchImpl(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,{
      headers:{Authorization:`Bearer ${tok}`}
    });
    if(!res.ok)throw new Error(`DRIVE_DOWNLOAD_${res.status}`);
    return res.blob();
  }

  // फक्त त्या महिन्याची monthly-permanent प्रत डाउनलोड, SHA-256 व decrypt करून पडताळल्यानंतरच 01-Latest व 02-Half-Monthly हटवल्या जातात.
  async function pruneDriveMonth({month,secret,keepLatestFileId=null}){
    if(!isMonth(month))throw new RangeError('DRIVE_MONTH');
    if(typeof verifyArchive!=='function')throw new TypeError('DRIVE_VERIFY_REQUIRED');
    const {folders}=await ensureBackupFolders();
    const tok=await token();
    const perms=await listTierFiles(tok,folders['monthly-permanent'],month);
    if(!perms.length)throw new Error('DRIVE_PERMANENT_REQUIRED');
    const permMeta=perms[0];
    const expectedHash=permMeta?.appProperties?.vyajSha256;
    if(!isHash(expectedHash))throw new Error('DRIVE_PERMANENT_HASH');
    const permBlob=await downloadFile(tok,permMeta.id);
    if(await sha256Hex(permBlob)!==expectedHash)throw new Error('DRIVE_PERMANENT_INTEGRITY');
    const verified=await verifyArchive(permBlob,secret);
    if(verified?.fingerprint!==expectedHash)throw new Error('DRIVE_PERMANENT_INTEGRITY');
    if((verified?.summary?.pendingEvents ?? 1)!==0)throw new Error('DRIVE_PENDING_UNSAFE');

    const deletedIds=[];
    for(const tempTier of ['latest','half-monthly']){
      if(PROTECTED_TIERS.has(tempTier))continue;
      const files=await listTierFiles(tok,folders[tempTier],month);
      for(const f of files){
        if(f.id===permMeta.id||f.id===keepLatestFileId)continue;
        if(PROTECTED_TIERS.has(f?.appProperties?.vyajTier))continue;
        await driveJson(fetchImpl,`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}`,tok,{method:'DELETE'});
        deletedIds.push(f.id);
      }
    }
    return Object.freeze({month,keptPermanentId:permMeta.id,deletedIds:Object.freeze(deletedIds)});
  }

  return Object.freeze({
    ensureBackupFolders,
    uploadEncryptedCopy,
    pruneDriveMonth,
    async listByTier(tier,month=null){
      if(!Object.hasOwn(SUBFOLDERS,tier))throw new RangeError('DRIVE_TIER');
      const {folders}=await ensureBackupFolders();
      return listTierFiles(await token(),folders[tier],month);
    }
  });
}

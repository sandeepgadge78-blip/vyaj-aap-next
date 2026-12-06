export const DRIVE_FILE_SCOPE='https://www.googleapis.com/auth/drive.file';
// Browser OAuth token फक्त RAM मध्ये राहतो; user gesture शिवाय OAuth popup चालत नाही.
export function createDriveTokenSession({oauth2,clientId,guard,clock=()=>Date.now(),timeoutMs=90000}){
  if(typeof oauth2?.initTokenClient!=='function'||typeof oauth2?.hasGrantedAllScopes!=='function'||
     typeof clientId!=='string'||!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)||
     typeof guard!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)
    throw new Error('DRIVE_OAUTH_CONFIG');
  let lease=null,active=null,last=0;
  const now=()=>{const t=clock();if(!Number.isSafeInteger(t)||t<last){lease=null;throw new Error('DRIVE_OAUTH_CLOCK');}last=t;return t;};
  function clear(){
    lease=null;
    if(active){const cancel=active.cancel;cancel(new Error('DRIVE_OAUTH_CANCELLED'));}
  }
  function getAccessToken(){
    try{guard();if(!lease||now()>=lease.until){lease=null;throw new Error('DRIVE_REAUTHORIZE');}return lease.token;}
    catch(e){lease=null;throw e;}
  }
  return Object.freeze({getAccessToken,clear,authorize(){
    guard();if(active)throw new Error('DRIVE_OAUTH_BUSY');lease=null;const start=now();
    return new Promise((resolve,reject)=>{
      const op={cancel:null};active=op;
      let timer;
      const finish=(error,result)=>{
        if(active!==op)return;
        active=null;clearTimeout(timer);
        if(error){lease=null;reject(error);}else resolve(result);
      };
      op.cancel=error=>finish(error);
      timer=setTimeout(()=>finish(new Error('DRIVE_OAUTH_TIMEOUT')),timeoutMs);
      try{
        const client=oauth2.initTokenClient({client_id:clientId,scope:DRIVE_FILE_SCOPE,include_granted_scopes:false,
          callback:response=>{
            if(active!==op)return;
            try{
              guard();const t=now(),token=response?.access_token;
              const expiry=typeof response?.expires_in==='string'&&/^\d+$/.test(response.expires_in)?Number(response.expires_in):response?.expires_in;
              const scopes=typeof response?.scope==='string'?response.scope.trim().split(/\s+/):[];
              if(response?.error||typeof token!=='string'||!token||token.length>8192||/\s/.test(token)||
                 String(response.token_type).toLowerCase()!=='bearer'||!Number.isSafeInteger(expiry)||expiry<=60||expiry>86400||
                 scopes.length!==1||scopes[0]!==DRIVE_FILE_SCOPE||!oauth2.hasGrantedAllScopes(response,DRIVE_FILE_SCOPE))throw new Error('DRIVE_OAUTH_DENIED');
              // TTL callback वेळेऐवजी request सुरू झाल्यापासून; 60s safety margin.
              const until=start+expiry*1000-60000;
              if(!Number.isSafeInteger(until)||t>=until)throw new Error('DRIVE_REAUTHORIZE');
              lease={token,until};finish(null,Object.freeze({expiresAt:until}));
            }catch(e){finish(e);}
          },error_callback:()=>finish(new Error('DRIVE_OAUTH_POPUP'))});
        client.requestAccessToken({prompt:'select_account'});
      }catch{finish(new Error('DRIVE_OAUTH_POPUP'));}
    });
  }});
}

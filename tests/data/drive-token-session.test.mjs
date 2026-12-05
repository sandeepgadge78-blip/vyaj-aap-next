import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDriveTokenSession,DRIVE_FILE_SCOPE} from '../../packages/security/src/drive-token-session.mjs';
function setup(timeoutMs=1000){
  let clock=1000,allowed=true,config,options,initiated=0;
  const oauth2={initTokenClient:c=>{config=c;return {requestAccessToken:o=>{options=o;initiated++;}};},
    hasGrantedAllScopes:r=>r.scope===DRIVE_FILE_SCOPE};
  const session=createDriveTokenSession({oauth2,clientId:'synthetic.apps.googleusercontent.com',guard:()=>{if(!allowed)throw Error('LOCKED');},clock:()=>clock,timeoutMs});
  const answer=(extra={})=>config.callback({access_token:'fake-access',token_type:'Bearer',expires_in:3600,scope:DRIVE_FILE_SCOPE,...extra});
  return {session,answer,config:()=>config,options:()=>options,initiated:()=>initiated,time:t=>{clock=t;},lock:()=>{allowed=false;}};
}
test('explicit gesture requests only drive.file; token expires conservatively without silent refresh',async()=>{
  const x=setup();assert.throws(x.session.getAccessToken,/DRIVE_REAUTHORIZE/);
  const p=x.session.authorize();assert.equal(x.initiated(),1);assert.equal(x.config().scope,DRIVE_FILE_SCOPE);
  assert.equal(x.config().include_granted_scopes,false);assert.equal(x.options().prompt,'select_account');
  x.answer();assert.deepEqual(await p,{expiresAt:3541000});assert.equal(x.session.getAccessToken(),'fake-access');
  x.time(3541000);assert.throws(x.session.getAccessToken,/DRIVE_REAUTHORIZE/);assert.equal(x.initiated(),1);
});
test('missing, broader or invalid scopes and response values reject',async()=>{
  for(const extra of [{scope:''},{scope:DRIVE_FILE_SCOPE+' https://www.googleapis.com/auth/drive'},{expires_in:0},{token_type:'bad'},{error:'access_denied'}]){
    const x=setup(),p=x.session.authorize();x.answer(extra);await assert.rejects(p,/DRIVE_OAUTH_DENIED/);
    assert.throws(x.session.getAccessToken,/DRIVE_REAUTHORIZE/);
  }
});
test('lock, clear, popup error, timeout and stale callback never grant token',async()=>{
  let x=setup(),p=x.session.authorize();x.lock();x.answer();await assert.rejects(p,/LOCKED/);
  x=setup();p=x.session.authorize();x.session.clear();await assert.rejects(p,/DRIVE_OAUTH_CANCELLED/);x.answer();
  assert.throws(x.session.getAccessToken,/DRIVE_REAUTHORIZE/);
  x=setup();p=x.session.authorize();x.config().error_callback();await assert.rejects(p,/DRIVE_OAUTH_POPUP/);
  x=setup(5);p=x.session.authorize();await assert.rejects(p,/DRIVE_OAUTH_TIMEOUT/);x.answer();
  assert.throws(x.session.getAccessToken,/DRIVE_REAUTHORIZE/);
});
test('clock rollback and session lock invalidate already obtained token',async()=>{
  let x=setup(),p=x.session.authorize();x.answer();await p;x.time(0);assert.throws(x.session.getAccessToken,/DRIVE_OAUTH_CLOCK/);
  x=setup();p=x.session.authorize();x.answer();await p;x.lock();assert.throws(x.session.getAccessToken,/LOCKED/);
});

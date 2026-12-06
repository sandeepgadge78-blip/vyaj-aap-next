// Separate origin/process from the financial app. This probe never imports Firestore.
import {initializeApp,deleteApp} from './firebase-app.js';
import * as sdk from './firebase-auth.js';
import {FirebaseOwnerGateway} from './packages/security/src/firebase-owner-gateway.mjs';
import {createDemoPinVerifier} from './packages/security/src/demo-pin-verifier.mjs';
const $=id=>document.getElementById(id),project='vyaj-infinity-x-demo';
let app,auth,gate,verifier,pin,busy=false,epoch=0,signedIn=false;
const status=message=>{$('status').textContent=message;};
function buttons(connected){
 for(const id of ['api-key','app-id','owner','demo-confirm','configure'])$(id).disabled=busy||connected;
 for(const id of ['email','password','email-signin','google-signin','enroll'])$(id).disabled=busy||!connected||signedIn;
 $('verify').disabled=busy||!signedIn;$('signout').disabled=busy||!connected;
}
async function dispose(){
 const a=app,g=gate,v=verifier,h=auth;
 app=auth=gate=verifier=pin=null;signedIn=false;g?.dispose();v?.dispose();
 try{if(h)await sdk.signOut(h);}finally{if(a)await deleteApp(a);}
}
async function configure(){
 if(busy||gate)return;busy=true;buttons(false);const current=++epoch;
 const apiKey=$('api-key').value.trim(),appId=$('app-id').value.trim(),owner=$('owner').value.trim();
 try{
  if(!$('demo-confirm').checked||!/^AIza[A-Za-z0-9_-]{25,100}$/.test(apiKey)||!/^1:[0-9]+:web:[a-f0-9]+$/.test(appId)||!/^[-A-Za-z0-9_]{1,128}$/.test(owner))throw Error('CONFIG');
  app=initializeApp({apiKey,appId,projectId:project,authDomain:project+'.firebaseapp.com'},'isolated-demo-auth-probe');
  auth=sdk.initializeAuth(app,{persistence:sdk.inMemoryPersistence,popupRedirectResolver:sdk.browserPopupRedirectResolver});
  await auth.authStateReady();
  pin=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');verifier=await createDemoPinVerifier(pin);
  if(current!==epoch)throw Error('STALE');
  gate=new FirebaseOwnerGateway({auth,sdk,owner,verifyPin:value=>verifier.verify(value),onIdentityChange:()=>status('Identity changed. Re-verify before any session use.')});
  status('Demo configuration prepared. Sign in explicitly.');
 }catch{try{await dispose();}catch{}status('Stopped: demo configuration invalid or initialization failed.');}
 finally{busy=false;buttons(Boolean(gate));}
}
async function login(kind){
 if(busy||!gate||signedIn)return;busy=true;buttons(true);const current=++epoch;
 const email=$('email').value.trim(),password=$('password').value;$('email').value='';$('password').value='';
 try{
  // Popup call starts in the direct click path; initialization was completed separately.
  if(kind==='email')await gate.signInEmail(email,password);else await gate.signInGoogle();
  if(current!==epoch)throw Error('STALE');
  signedIn=true;status('Signed in. Verify demo owner claims now. No financial data accessed.');
 }catch{try{await dispose();}catch{}status('Stopped: sign-in failed or owner mismatch. No data accessed.');}
 finally{busy=false;buttons(Boolean(gate));}
}
// Enrollment is intentionally separate from the owner gateway: no unlock or financial session.
$('enroll').addEventListener('click',async()=>{
 if(busy||!gate||signedIn)return;
 busy=true;buttons(true);
 const email=$('email').value.trim(),password=$('password').value,owner=$('owner').value.trim();
 $('password').value='';
 let message='Stopped: demo email verification failed.';
 try{
  const {user}=await sdk.signInWithEmailAndPassword(auth,email,password);
  const {claims:c}=await sdk.getIdTokenResult(user,true);
  if(user.uid!==owner||user.isAnonymous!==false||c.aud!==project||c.iss!=='https://securetoken.google.com/'+project||c.sub!==owner||c.firebase?.sign_in_provider!=='password')throw Error('OWNER_DENIED');
  if(user.emailVerified===true)message='Email already verified. Enter password and sign in normally.';
  else{await sdk.sendEmailVerification(user);message='Verification email sent. Open the email link, then enter password and sign in normally.';}
 }catch(e){const code=e?.code; if(typeof code==='string'&&/^auth\/[a-z-]{1,80}$/.test(code))message+=' '+code;}
 finally{
  try{await sdk.signOut(auth);}catch{try{await dispose();}catch{}message='Stopped: could not verify sign-out. Reload the page.';}
  busy=false;buttons(Boolean(gate));status(message);
 }
});
$('configure').addEventListener('click',configure);
$('email-signin').addEventListener('click',()=>login('email'));
$('google-signin').addEventListener('click',()=>login('google'));
$('verify').addEventListener('click',async()=>{
 if(busy||!gate)return;busy=true;buttons(true);const current=epoch;
 try{await gate.authenticate();const session=await gate.unlock(pin);if(current!==epoch||!session||!gate.tick())throw Error('LOCKED');status('PASS: expected verified demo owner and PIN-gated local session. Remote financial sync is NOT verified.');}
 catch{gate?.lock();status('FAIL: owner verification/session denied.');}
 finally{busy=false;buttons(Boolean(gate));}
});
$('signout').addEventListener('click',async()=>{
 if(busy)return;busy=true;epoch++;buttons(true);try{await dispose();status('Signed out and local session cleared.');}
 catch{status('Local session cleared. SDK sign-out response not verified.');}
 finally{for(const id of ['api-key','app-id','owner','email','password'])$(id).value='';$('demo-confirm').checked=false;busy=false;buttons(false);}
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible'){gate?.suspend();status('Background: session locked. Re-verify on return.');}else gate?.resume();});
buttons(false);
window.addEventListener('pagehide',()=>{epoch++;gate?.dispose();verifier?.dispose();$('password').value='';});

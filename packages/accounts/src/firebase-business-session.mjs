// Trusted composition root for the approved demo project. SDK and key custody are supplied by host.
// Never import a live Firebase config, credential, or remote financial write adapter here.
import {FirebaseOwnerGateway} from '../../security/src/firebase-owner-gateway.mjs';
import {BusinessSession} from './business-session.mjs';
export function createFirebaseBusinessSession({auth,sdk,owner,name,verifyPin,onClear,clock,idleClock}){
 let shell,disposed=false;
 const gate=new FirebaseOwnerGateway({auth,sdk,owner,verifyPin,clock,idleClock,onIdentityChange:()=>shell?.tick()});
 try{shell=new BusinessSession({gate,owner,name,onClear});}catch(error){gate.dispose();throw error;}
 const check=()=>{if(disposed)throw Error('FIREBASE_BUSINESS_DISPOSED');};
 return Object.freeze({
  session:shell,
  async signInEmail(email,password){check();shell.lock();return gate.signInEmail(email,password);},
  async signInGoogle(){check();shell.lock();return gate.signInGoogle();},
  async signOut(){check();return shell.signOut();},
  suspend(){check();shell.lock();gate.suspend();},
  resume(){check();gate.resume();}, // Resume never unlocks or restores financial data.
  dispose(){if(!disposed){disposed=true;try{shell.lock();}finally{gate.dispose();}}}
 });
}

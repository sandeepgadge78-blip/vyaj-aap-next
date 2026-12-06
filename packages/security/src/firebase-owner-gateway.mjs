import {AppLockController} from './app-lock.mjs';
const PROJECT='vyaj-infinity-x-demo',LEASE_MS=300000;
function ownerId(v){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new RangeError('OWNER');return v;}
// Firebase SDK injection: client-side policy, server-side token verification नाही.
export class FirebaseOwnerGateway{
  #auth;#sdk;#owner;#clock;#seen=0;#lock;#unsubscribe;#observed=false;#epoch=0;#lease=null;#disposed=false;#busy=false;#signedOut=false;#intent=0;
  constructor({auth,sdk,owner,verifyPin,onIdentityChange=()=>{},clock=()=>Date.now(),idleClock=()=>performance.now()}){
    if(typeof onIdentityChange!=='function')throw new TypeError('IDENTITY_OBSERVER');
    if(auth?.app?.options?.projectId!==PROJECT)throw new Error('DEMO_PROJECT_REQUIRED');
    if(!sdk||!['onIdTokenChanged','getIdTokenResult','signInWithEmailAndPassword','signInWithPopup','GoogleAuthProvider','signOut'].every(k=>typeof sdk[k]==='function'))throw new TypeError('SDK_ADAPTER');
    this.#auth=auth;this.#sdk=sdk;this.#owner=ownerId(owner);this.#clock=clock;
    this.#lock=new AppLockController({owner,verifyPin,clock:idleClock,verifyOwner:()=>this.#verify()});
    this.#unsubscribe=sdk.onIdTokenChanged(auth,()=>{if(!this.#disposed){this.#observed=true;this.#invalidate();onIdentityChange();}},()=>{if(!this.#disposed){this.#observed=false;this.#invalidate();onIdentityChange();}});
    if(typeof this.#unsubscribe!=='function'){this.#invalidate();throw new TypeError('SDK_OBSERVER');}
  }
  #invalidate(){this.#epoch++;this.#lease=null;this.#lock.signOut();}
  #open(){if(this.#disposed)throw new Error('GATEWAY_DISPOSED');}
  #now(){const t=this.#clock();if(!Number.isSafeInteger(t)||t<0||t<this.#seen){this.#invalidate();throw new Error('AUTH_CLOCK');}this.#seen=t;return t;}
  #user(){const u=this.#auth.currentUser;if(!u||u.uid!==this.#owner||u.isAnonymous!==false||u.emailVerified!==true)throw new Error('OWNER_DENIED');return u;}
  async #verify(){
    this.#open();if(this.#signedOut)throw new Error('SIGN_IN_REQUIRED');if(!this.#observed)throw new Error('AUTH_NOT_READY');
    const user=this.#user(),epoch=this.#epoch;const r=await this.#sdk.getIdTokenResult(user,false);
    this.#open();if(epoch!==this.#epoch||user!==this.#user())throw new Error('AUTH_CHANGED');
    const now=this.#now(),c=r?.claims,provider=c?.firebase?.sign_in_provider;
    if(!c||c.aud!==PROJECT||c.iss!=='https://securetoken.google.com/'+PROJECT||c.sub!==this.#owner||c.email_verified!==true||!['password','google.com'].includes(provider)||r.signInProvider!==provider||![c.exp,c.iat,c.auth_time].every(Number.isSafeInteger)||c.auth_time<0||c.iat<c.auth_time||c.iat*1000>now||c.exp<=c.iat||c.exp*1000<=now||!Number.isSafeInteger(c.exp*1000))throw new Error('TOKEN_POLICY');
    this.#lease={user,until:Math.min(c.exp*1000,now+LEASE_MS)};return this.#owner;
  }
  #check(){this.#open();try{if(!this.#lease||this.#user()!==this.#lease.user||this.#now()>=this.#lease.until)throw new Error('IDENTITY_LEASE_REQUIRED');}catch(e){this.#invalidate();throw e;}}
  async #exclusive(work){this.#open();if(this.#busy)throw new Error('AUTH_BUSY');this.#busy=true;try{return await work();}finally{this.#busy=false;}}
  authenticate(){return this.#exclusive(async()=>{this.#invalidate();try{await this.#lock.authenticate();this.#check();return true;}catch(e){this.#invalidate();throw e;}});}
  async #login(work){return this.#exclusive(async()=>{this.#signedOut=true;const intent=++this.#intent;this.#invalidate();try{await work();this.#open();if(intent!==this.#intent)throw new Error('AUTH_CHANGED');this.#user();this.#signedOut=false;return true;}finally{this.#invalidate();}});}
  signInEmail(email,password){if(typeof email!=='string'||email.length<3||email.length>320||typeof password!=='string'||password.length<1||password.length>1024)return Promise.reject(new RangeError('LOGIN_INPUT'));return this.#login(()=>this.#sdk.signInWithEmailAndPassword(this.#auth,email,password));}
  signInGoogle(){return this.#login(()=>this.#sdk.signInWithPopup(this.#auth,new this.#sdk.GoogleAuthProvider()));}
  signOut(){this.#signedOut=true;this.#intent++;this.#invalidate();return this.#exclusive(()=>this.#sdk.signOut(this.#auth));}
  unlock(pin){this.#check();return this.#lock.unlock(pin).then(session=>{this.#check();return session;});}
  assert(session,owner){this.#check();return this.#lock.assert(session,owner);}
  activity(session){this.#check();this.#lock.activity(session);}
  authorizeCritical(session,action,digest,pin){this.#check();return this.#lock.authorizeCritical(session,action,digest,pin).then(token=>{this.#check();return token;});}
  consumeCritical(session,token,action,digest){this.#check();return this.#lock.consumeCritical(session,token,action,digest);}
  lock(){this.#lock.lock();}
  suspend(){this.#lock.suspend();}
  resume(){this.#lock.resume();}
  tick(){try{this.#check();return this.#lock.tick();}catch{return false;}}
  dispose(){if(!this.#disposed){this.#disposed=true;this.#invalidate();this.#unsubscribe();}}
}

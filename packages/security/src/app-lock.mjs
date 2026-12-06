import {OwnerSessionGate} from './owner-session.mjs';
const ACTIONS=new Set(['settlement','reversal','restore','import','month-close','key-rotation','business-settings','export','delete']);
function ownerId(v){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new RangeError('OWNER');return v;}
function pinFormat(v){if(typeof v!=='string'||!/^\d{6}$/.test(v))throw new RangeError('PIN_FORMAT');return v;}
function actionCheck(action,digest){if(!ACTIONS.has(action)||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw new RangeError('CRITICAL_ACTION');}
// Trusted adapter आवश्यक: UID string स्वतः login चा पुरावा नाही.
export class AppLockController{
  #owner;#gate;#verifyOwner;#verifyPin;#clock;#seen=0;#epoch=0;#identity=false;#visible=true;#busy=false;#session=null;#permit=null;#failures=0;#blockedUntil=0;
  constructor({owner,verifyOwner,verifyPin,clock=()=>performance.now()}){
    this.#owner=ownerId(owner);if([verifyOwner,verifyPin,clock].some(v=>typeof v!=='function'))throw new TypeError('SECURITY_ADAPTER');
    this.#verifyOwner=verifyOwner;this.#verifyPin=verifyPin;this.#clock=clock;this.#gate=new OwnerSessionGate(owner,{clock:()=>this.#now()});
  }
  #now(){const n=this.#clock();if(!Number.isFinite(n)||n<0||n<this.#seen){this.signOut();throw new Error('SESSION_CLOCK');}this.#seen=n;return n;}
  lock(){this.#epoch++;this.#session=null;this.#permit=null;this.#gate.lock();}
  signOut(){this.lock();this.#identity=false;}
  suspend(){this.#visible=false;this.lock();}
  resume(){this.#visible=true;this.lock();}
  #foreground(){if(!this.#visible)throw new Error('APP_BACKGROUND');}
  #eligible(){this.#foreground();if(!this.#identity)throw new Error('IDENTITY_REQUIRED');if(this.#now()<this.#blockedUntil)throw new Error('PIN_COOLDOWN');}
  async #exclusive(work){if(this.#busy)throw new Error('SECURITY_BUSY');this.#busy=true;try{return await work();}finally{this.#busy=false;}}
  #unchanged(epoch){this.#foreground();if(epoch!==this.#epoch)throw new Error('SESSION_CHANGED');}
  authenticate(){return this.#exclusive(async()=>{this.#foreground();this.signOut();const epoch=this.#epoch;const uid=await this.#verifyOwner();this.#unchanged(epoch);if(uid!==this.#owner)throw new Error('OWNER_DENIED');this.#identity=true;return true;});}
  async #checkPin(pin,epoch){let ok;try{ok=await this.#verifyPin(pinFormat(pin));}catch(e){this.lock();throw e;}if(ok!==true){this.#failures=Math.min(5,this.#failures+1);if(this.#failures===5)this.#blockedUntil=this.#now()+30000;this.lock();throw new Error('PIN_DENIED');}this.#unchanged(epoch);this.#failures=0;this.#blockedUntil=0;}
  unlock(pin){return this.#exclusive(async()=>{this.#eligible();this.lock();const epoch=this.#epoch;await this.#checkPin(pin,epoch);this.#eligible();this.#session=this.#gate.unlock(this.#owner);return this.#session;});}
  assert(session,owner){this.#foreground();if(!this.#identity||session===null||session!==this.#session||owner!==this.#owner)throw new Error('SESSION_DENIED');try{return this.#gate.assert(session,owner);}catch(e){this.lock();throw e;}}
  activity(session){this.assert(session,this.#owner);this.#gate.activity(session);}
  // UI timer ने tick कॉल करावा; background/screen-off events native adapter ने द्यावेत.
  tick(){if(!this.#session)return false;try{this.assert(this.#session,this.#owner);return true;}catch{return false;}}
  status(){const now=this.#now();const active=this.tick();return Object.freeze({active,identity:this.#identity,visible:this.#visible,failures:this.#failures,retryAfterMs:Math.max(0,this.#blockedUntil-now)});}
  authorizeCritical(session,action,digest,pin){return this.#exclusive(async()=>{this.#eligible();this.assert(session,this.#owner);actionCheck(action,digest);this.#permit=null;const epoch=this.#epoch;await this.#checkPin(pin,epoch);this.assert(session,this.#owner);const token=Object.freeze({});this.#permit={token,session,action,digest,expires:this.#now()+30000};return token;});}
  consumeCritical(session,token,action,digest){this.assert(session,this.#owner);actionCheck(action,digest);const p=this.#permit;if(!p||p.token!==token||p.session!==session||p.action!==action||p.digest!==digest||this.#now()>=p.expires){this.#permit=null;throw new Error('CRITICAL_DENIED');}this.#permit=null;return true;}
}

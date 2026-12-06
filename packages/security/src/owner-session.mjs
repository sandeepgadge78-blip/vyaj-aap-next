// स्थानिक access gate. Firebase token verification किंवा authentication नाही.
function uid(v){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new RangeError('OWNER');return v;}
export class OwnerSessionGate{
  #owner;#session=null;#last=0;#seen=0;#clock;#timeout;
  constructor(owner,{clock=()=>performance.now(),timeout=60000}={}){
    this.#owner=uid(owner);if(typeof clock!=='function'||!Number.isSafeInteger(timeout)||timeout<1||timeout>60000)throw new RangeError('SESSION_CONFIG');this.#clock=clock;this.#timeout=timeout;
  }
  #now(){const t=this.#clock();if(!Number.isFinite(t)||t<0||t<this.#seen){this.lock();throw new Error('SESSION_CLOCK');}this.#seen=t;return t;}
  // फक्त विश्वासार्ह auth/lock boundary ने कॉल करणे; दिलेला UID स्वतः पुरावा नाही.
  unlock(owner){this.lock();if(uid(owner)!==this.#owner)throw new Error('OWNER_DENIED');this.#last=this.#now();this.#session=Object.freeze({owner:this.#owner});return this.#session;}
  lock(){this.#session=null;}
  assert(session,owner){if(session===null||session!==this.#session||owner!==this.#owner)throw new Error('SESSION_DENIED');const now=this.#now();if(now-this.#last>=this.#timeout){this.lock();throw new Error('SESSION_EXPIRED');}return true;}
  activity(session){this.assert(session,this.#owner);this.#last=this.#now();}
}

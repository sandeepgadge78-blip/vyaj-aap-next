// Synthetic reference: 6-digit PIN ला स्वतंत्र durable encryption secret मानू नका.
function check(pin){if(typeof pin!=='string'||!/^\d{6}$/.test(pin))throw new RangeError('PIN_FORMAT');}
async function derive(pin,salt){check(pin);const bytes=new TextEncoder().encode(pin);try{const key=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},key,256));}finally{bytes.fill(0);}}
export async function createDemoPinVerifier(pin){
  check(pin);const salt=crypto.getRandomValues(new Uint8Array(16)),expected=await derive(pin,salt);let disposed=false;
  return Object.freeze({async verify(candidate){if(disposed)throw new Error('VERIFIER_DISPOSED');const actual=await derive(candidate,salt);try{if(disposed)throw new Error('VERIFIER_DISPOSED');let diff=0;for(let i=0;i<expected.length;i++)diff|=expected[i]^actual[i];return diff===0;}finally{actual.fill(0);}},dispose(){disposed=true;expected.fill(0);salt.fill(0);}});
}

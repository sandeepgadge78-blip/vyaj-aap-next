import {createCipheriv,createHash,pbkdf2Sync,randomBytes} from 'node:crypto';
export const owner='synthetic-owner',secret='synthetic-legacy-passkey';
export const payload=()=>({format:3,ownerUid:owner,borrowers:[
 {id:'b1',name:'Synthetic test name',principal:45000.25,originalPrincipal:50000,v17OpeningPrincipal:50000,schemaVersion:2,paymentHistory:[{id:'p1',amount:5000}],promiseList:[{id:'pr1'}],paidMonths:{'2026-12':true}},
 {id:'b2',name:'Synthetic closed',principal:'100.01',accountStatus:'closed',isDeleted:true,schemaVersion:1}
],udhaari:[{id:'u1',amount:1000,paidAmount:100.10,payments:[{id:'up1'}]}],cashbook:[{id:'c1',type:'in',amount:'120.25'},{id:'c2',type:'out',amount:10}],documents:[{borrowerId:'b1',doc:{id:'d1',name:'Synthetic'}}],statements:[{id:'2026-11',closed:true}],profile:{bizName:'Synthetic business'},settings:null});
const sha=v=>createHash('sha256').update(v).digest('hex');
export function legacyEnvelope(data,opts={}){
 if(opts.imageDigest)data={...data,imageDigest:sha(JSON.stringify(data,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v))};
 const plain=Buffer.from(JSON.stringify(data)),salt=randomBytes(16),iv=randomBytes(12),key=pbkdf2Sync(secret,salt,150000,32,'sha256'),cipher=createCipheriv('aes-256-gcm',key,iv);
 const c=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
 return {v:16,app:'VyajInfinityX',sha256:opts.badHash?'0'.repeat(64):sha(plain),salt:salt.toString('base64'),iv:iv.toString('base64'),data:c.toString('base64')};
}
export const blob=(data,opts)=>new Blob([JSON.stringify(legacyEnvelope(data,opts))]);

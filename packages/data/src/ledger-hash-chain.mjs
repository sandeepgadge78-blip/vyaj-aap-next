// Derived audit proof over canonical immutable event wires and balanced journal postings.
// No stored-format change. A known independently retained head is required for tamper evidence.
import {copyLog} from './browser-checkpoint.mjs';
const enc=new TextEncoder();
const digest=async parts=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(parts)))),b=>b.toString(16).padStart(2,'0')).join('');
const id=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(v))throw Error('CHAIN_ID');return v;};
async function chain(owner,stream,kind,items){
 let head=await digest(['vyaj-ledger-chain-v1',owner,stream,kind]);
 for(let i=0;i<items.length;i++)head=await digest(['vyaj-ledger-link-v1',owner,stream,kind,i+1,head,items[i]]);
 return head;
}
export async function ledgerHashProof(owner,stream,log,entries){
 id(owner);id(stream);const wires=copyLog(log);
 if(!Array.isArray(entries)||entries.length>wires.length)throw Error('CHAIN_ENTRIES');
 const ids=new Set();const rows=entries.map(e=>{
  const key=id(e.id);if(ids.has(key)||typeof e.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||!Array.isArray(e.postings)||e.postings.length<2||e.postings.length>32)throw Error('CHAIN_ENTRY');ids.add(key);
  let d=0n,c=0n;const accounts=new Set();const postings=e.postings.map(p=>{
   const account=id(p.account);if(accounts.has(account)||typeof p.debit!=='bigint'||typeof p.credit!=='bigint'||p.debit<0n||p.credit<0n||(p.debit===0n)===(p.credit===0n))throw Error('CHAIN_POSTING');accounts.add(account);d+=p.debit;c+=p.credit;return [account,p.debit.toString(),p.credit.toString()];
  });if(d!==c)throw Error('CHAIN_UNBALANCED');return [key,e.date,postings];
 });
 const [eventHead,journalHead]=await Promise.all([chain(owner,stream,'events',wires),chain(owner,stream,'postings',rows)]);
 const head=await digest(['vyaj-ledger-proof-v1',owner,stream,wires.length,rows.length,eventHead,journalHead]);
 return Object.freeze({version:1,revision:wires.length,journalEntries:rows.length,eventHead,journalHead,head});
}
export function matchesLedgerProof(proof,expected){
 if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))throw Error('CHAIN_TRUSTED_HEAD');
 return proof.head===expected;
}

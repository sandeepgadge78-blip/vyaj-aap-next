import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,deleteDoc,getDocs,collection} from 'firebase/firestore';
// Emulator-only. Never use a real project or a remote host.
test('synthetic owner-only read probe, all financial writes denied',async()=>{
  const address=process.env.FIRESTORE_EMULATOR_HOST;
  if(!/^127\.0\.0\.1:[0-9]{1,5}$/.test(address??''))throw Error('LOCAL_EMULATOR_REQUIRED');
  const port=Number(address.split(':')[1]);if(port<1||port>65535)throw Error('PORT');
  const env=await initializeTestEnvironment({projectId:'demo-vyaj-owner-probe',firestore:{host:'127.0.0.1',port,rules:await readFile(new URL('../../firebase/emulator/owner-probe.rules',import.meta.url),'utf8')}});
  try{
    const claims={email_verified:true,firebase:{sign_in_provider:'password'}};
    const owner=env.authenticatedContext('demo-owner',claims).firestore();
    const google=env.authenticatedContext('demo-owner',{...claims,firebase:{sign_in_provider:'google.com'}}).firestore();
    const probe=db=>doc(db,'users/demo-owner/securityProbe/demo');
    await env.withSecurityRulesDisabled(async ctx=>setDoc(probe(ctx.firestore()),{synthetic:true}));
    await assertSucceeds(getDoc(probe(owner)));await assertSucceeds(getDoc(probe(google)));
    for(const db of [env.unauthenticatedContext().firestore(),env.authenticatedContext('other',claims).firestore(),env.authenticatedContext('demo-owner',{...claims,email_verified:false}).firestore(),env.authenticatedContext('demo-owner',{...claims,firebase:{sign_in_provider:'anonymous'}}).firestore()])await assertFails(getDoc(probe(db)));
    await assertFails(getDoc(doc(owner,'users/other/securityProbe/demo')));
    await assertFails(getDocs(collection(owner,'users/demo-owner/securityProbe')));
    await assertFails(setDoc(probe(owner),{synthetic:false}));await assertFails(deleteDoc(probe(owner)));
    await assertFails(setDoc(doc(owner,'users/demo-owner/journalEntries/test'),{amount:'100'}));
    await assertFails(getDoc(doc(owner,'users/demo-owner/journalEntries/test')));
  }finally{await env.cleanup();}
});

// Candidate production file remains deny-all; run only against local synthetic emulator.
test('candidate Firestore rules deny owner reads and all financial writes',async()=>{
  const address=process.env.FIRESTORE_EMULATOR_HOST;
  if(!/^127\.0\.0\.1:[0-9]{1,5}$/.test(address??''))throw Error('LOCAL_EMULATOR_REQUIRED');
  const port=Number(address.split(':')[1]);if(port<1||port>65535)throw Error('PORT');
  const env=await initializeTestEnvironment({projectId:'demo-vyaj-owner-probe',firestore:{host:'127.0.0.1',port,rules:await readFile(new URL('../../firebase/firestore.rules',import.meta.url),'utf8')}});
  try{
    const path='users/demo-owner/journalEntries/synthetic';
    await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),path),{amount:'100'}));
    for(const db of [env.unauthenticatedContext().firestore(),env.authenticatedContext('demo-owner',{email_verified:true,firebase:{sign_in_provider:'password'}}).firestore()]){
      await assertFails(getDoc(doc(db,path)));await assertFails(setDoc(doc(db,path),{amount:'200'}));await assertFails(deleteDoc(doc(db,path)));
    }
  }finally{await env.cleanup();}
});

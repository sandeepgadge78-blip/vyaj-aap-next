import {calendarDay,parseRupees} from '../../../dist/finance/core.js';

const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
const istDateFmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const isYm=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isHex64=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);

function fromBase64(b64){
  if(typeof b64!=='string'||!b64.length)throw new RangeError('LEGACY_BASE64');
  const bin=atob(b64);
  const out=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
  return out;
}
async function sha256Hex(text){
  const hash=await crypto.subtle.digest('SHA-256',encoder.encode(text));
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}

// जुन्या VyajInfinityX v12/v16 encrypted (.enc.json) फाइलचे सुरक्षित decryption.
export async function decryptLegacyBackupEnvelope(input,passphrase){
  if(typeof passphrase!=='string'||passphrase.length<6)throw new RangeError('LEGACY_PASSPHRASE');
  const env=typeof input==='string'?JSON.parse(input):input;
  if(!env||Object.getPrototypeOf(env)!==Object.prototype||(env.v!==16&&env.v!==12)||
     env.app!=='VyajInfinityX')throw new Error('LEGACY_ENVELOPE_FORMAT');
  if(env.v===16&&!isHex64(env.sha256))throw new Error('LEGACY_ENVELOPE_HASH');
  const salt=fromBase64(env.salt),iv=fromBase64(env.iv),cipher=fromBase64(env.data);
  if(salt.length<8||iv.length!==12||cipher.length<16)throw new RangeError('LEGACY_ENVELOPE_BYTES');
  const passBytes=encoder.encode(passphrase);
  try{
    const baseKey=await crypto.subtle.importKey('raw',passBytes,'PBKDF2',false,['deriveKey']);
    const aesKey=await crypto.subtle.deriveKey(
      {name:'PBKDF2',hash:'SHA-256',salt,iterations:150000},
      baseKey,{name:'AES-GCM',length:256},false,['decrypt']
    );
    const plainBytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv},aesKey,cipher));
    let jsonText;
    try{
      jsonText=decoder.decode(plainBytes);
    }finally{
      plainBytes.fill(0);
    }
    if(env.sha256!==undefined){
      const actualHash=await sha256Hex(jsonText);
      if(actualHash!==env.sha256)throw new Error('LEGACY_ENVELOPE_CHECKSUM');
    }
    return Object.freeze({formatVersion:env.v,payload:JSON.parse(jsonText)});
  }finally{
    passBytes.fill(0);
  }
}

// जुन्या संख्यात्मक किंवा दशांश मूल्यांचे strict BigInt पैशांत रूपांतर; चुकीच्या मूल्यावर silently 0n होत नाही.
export function legacyRupeesToPaise(raw,fieldName='amount'){
  if(typeof raw==='number'){
    if(!Number.isFinite(raw))throw new RangeError(`INVALID_NUMBER:${fieldName}`);
    const s=raw.toFixed(2);
    return parseRupees(s);
  }
  if(typeof raw==='string'){
    const cleaned=raw.replace(/[₹,\s]/g,'').trim();
    if(!/^-?\d+(?:\.\d{1,2})?$/.test(cleaned))throw new RangeError(`INVALID_DECIMAL:${fieldName}`);
    const normalized=cleaned.replace(/^(-?)0+(?=\d)/,'$1');
    return parseRupees(normalized);
  }
  throw new TypeError(`UNSUPPORTED_MONEY:${fieldName}`);
}

function normalizeEventIstDate(rawDate,rawYm,warnings,context){
  if(typeof rawDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(rawDate)){
    calendarDay(rawDate);
    const ym=rawDate.slice(0,7);
    if(isYm(rawYm)&&rawYm!==ym)warnings.push(`EVENT_YM_MISMATCH:${context}:${rawYm}->${ym}`);
    return {date:rawDate,ym:isYm(rawYm)?rawYm:ym};
  }
  if(typeof rawDate==='string'&&rawDate.includes('T')){
    const parsed=new Date(rawDate);
    if(Number.isNaN(parsed.getTime()))throw new RangeError(`INVALID_ISO:${context}`);
    const istDate=istDateFmt.format(parsed);
    const istYm=istDate.slice(0,7);
    if(isYm(rawYm)&&rawYm!==istYm)warnings.push(`UTC_IST_MONTH_SHIFT:${context}:${rawYm}->${istYm}`);
    else if(rawDate.slice(0,7)!==istYm)warnings.push(`UTC_IST_DATE_REPAIRED:${context}:${rawDate.slice(0,10)}->${istDate}`);
    return {date:istDate,ym:isYm(rawYm)?rawYm:istYm};
  }
  if(isYm(rawYm))return {date:`${rawYm}-01`,ym:rawYm};
  throw new RangeError(`MISSING_DATE:${context}`);
}

function normalizeBorrower(b,errors,warnings){
  if(!b||typeof b!=='object'||typeof b.id!=='string'||!b.id.trim()){
    errors.push('BORROWER_MISSING_ID');
    return null;
  }
  const id=b.id.trim();
  let currentPrincipalPaise=0n;
  try{
    currentPrincipalPaise=legacyRupeesToPaise(b.principal ?? 0,`${id}.principal`);
    if(currentPrincipalPaise<0n)errors.push(`NEGATIVE_PRINCIPAL:${id}`);
  }catch(e){errors.push(e.message);}

  let openingPrincipalPaise=currentPrincipalPaise;
  let openingPrincipalSource='fallback_current';
  if(b.v17OpeningPrincipal!==undefined&&b.v17OpeningPrincipal!==null){
    try{
      openingPrincipalPaise=legacyRupeesToPaise(b.v17OpeningPrincipal,`${id}.v17OpeningPrincipal`);
      if(openingPrincipalPaise<0n)errors.push(`NEGATIVE_OPENING_PRINCIPAL:${id}`);
      openingPrincipalSource='v17OpeningPrincipal';
    }catch(e){errors.push(e.message);}
  }else if(b.originalPrincipal!==undefined&&b.originalPrincipal!==null){
    try{
      openingPrincipalPaise=legacyRupeesToPaise(b.originalPrincipal,`${id}.originalPrincipal`);
      if(openingPrincipalPaise<0n)errors.push(`NEGATIVE_ORIGINAL_PRINCIPAL:${id}`);
      openingPrincipalSource='originalPrincipal';
    }catch(e){errors.push(e.message);}
  }else{
    warnings.push(`MISSING_ORIGINAL_PRINCIPAL:${id}`);
  }

  let walletBalancePaise=0n;
  if(b.v16AdvanceWallet&&typeof b.v16AdvanceWallet==='object'){
    try{
      if(typeof b.v16AdvanceWallet.balancePaise==='string'){
        if(!/^-?\d+$/.test(b.v16AdvanceWallet.balancePaise))throw new RangeError(`INVALID_WALLET_PAISE:${id}`);
        walletBalancePaise=BigInt(b.v16AdvanceWallet.balancePaise);
      }else if(b.v16AdvanceWallet.balance!==undefined){
        walletBalancePaise=legacyRupeesToPaise(b.v16AdvanceWallet.balance,`${id}.wallet`);
      }
      if(walletBalancePaise<0n)errors.push(`NEGATIVE_WALLET:${id}`);
    }catch(e){errors.push(e.message);}
  }

  const extraPrincipals=[];
  if(Array.isArray(b.extraPrincipals)){
    for(let i=0;i<b.extraPrincipals.length;i++){
      const ev=b.extraPrincipals[i];
      try{
        const norm=normalizeEventIstDate(ev?.date,ev?.ym,warnings,`${id}.extraPrincipals[${i}]`);
        const amountPaise=legacyRupeesToPaise(ev?.amount ?? 0,`${id}.extraPrincipals[${i}].amount`);
        extraPrincipals.push(Object.freeze({date:norm.date,ym:norm.ym,amountPaise,isCompound:Boolean(ev?.isCompound),note:String(ev?.note ?? '')}));
      }catch(e){errors.push(e.message);}
    }
  }

  const principalReductions=[];
  if(Array.isArray(b.principalReductions)){
    for(let i=0;i<b.principalReductions.length;i++){
      const ev=b.principalReductions[i];
      try{
        const norm=normalizeEventIstDate(ev?.date,ev?.ym,warnings,`${id}.principalReductions[${i}]`);
        const amountPaise=legacyRupeesToPaise(ev?.amount ?? 0,`${id}.principalReductions[${i}].amount`);
        principalReductions.push(Object.freeze({date:norm.date,ym:norm.ym,amountPaise,note:String(ev?.note ?? '')}));
      }catch(e){errors.push(e.message);}
    }
  }

  const seenTxIds=new Set();
  const paymentHistory=[];
  if(Array.isArray(b.paymentHistory)){
    for(let i=0;i<b.paymentHistory.length;i++){
      const p=b.paymentHistory[i];
      const txId=typeof p?.txId==='string'&&p.txId?p.txId:(typeof p?.id==='string'?p.id:'');
      if(txId){
        if(seenTxIds.has(txId))errors.push(`DUPLICATE_PAYMENT_TX:${id}:${txId}`);
        seenTxIds.add(txId);
      }
      try{
        const amountPaise=legacyRupeesToPaise(p?.amount ?? 0,`${id}.paymentHistory[${i}].amount`);
        if(amountPaise<0n&&!p?.adjustmentOf)errors.push(`NEGATIVE_PAYMENT:${id}:${i}`);
        const norm=normalizeEventIstDate(p?.date,p?.ym,warnings,`${id}.paymentHistory[${i}]`);
        paymentHistory.push(Object.freeze({
          id:String(p?.id ?? txId),txId,ym:norm.ym,date:norm.date,
          mode:String(p?.mode ?? 'Cash'),type:String(p?.type ?? ''),
          amountPaise,isReversed:Boolean(p?.isReversed),note:String(p?.note ?? '')
        }));
      }catch(e){errors.push(e.message);}
    }
  }

  const paymentIds=b.paymentIds&&typeof b.paymentIds==='object'?Object.keys(b.paymentIds).filter(k=>b.paymentIds[k]===true):[];
  for(const pid of paymentIds){
    if(!seenTxIds.has(pid))warnings.push(`PAYMENT_ID_NOT_IN_HISTORY:${id}:${pid}`);
  }

  return Object.freeze({
    legacyId:id,
    name:String(b.name ?? ''),
    mobile:String(b.mobile ?? ''),
    guarantor:String(b.guarantor ?? ''),
    extraGuarantors:Array.isArray(b.extraGuarantors)?b.extraGuarantors.map(String):[],
    accountStatus:b.accountStatus==='closed'?'closed':'active',
    isDeleted:Boolean(b.isDeleted),
    startYm:isYm(b.startYm)?b.startYm:'',
    loanDate:typeof b.loanDate==='string'?b.loanDate:'',
    rate:Number(b.rate ?? 0),
    ratePeriod:['monthly','daily','yearly'].includes(b.ratePeriod)?b.ratePeriod:'monthly',
    interestType:b.interestType==='flat'?'flat':'reducing',
    openingPrincipalPaise,
    openingPrincipalSource,
    currentPrincipalPaise,
    walletBalancePaise,
    extraPrincipals:Object.freeze(extraPrincipals),
    principalReductions:Object.freeze(principalReductions),
    paymentHistory:Object.freeze(paymentHistory),
    paymentIds:Object.freeze(paymentIds),
    v16Terms:Array.isArray(b.v16Terms)?structuredClone(b.v16Terms):[],
    v16InterestLocks:b.v16InterestLocks&&typeof b.v16InterestLocks==='object'?structuredClone(b.v16InterestLocks):{},
    v18Compound:b.v18Compound&&typeof b.v18Compound==='object'?structuredClone(b.v18Compound):null,
    receiptCorrections:Array.isArray(b.receiptCorrections)?structuredClone(b.receiptCorrections):[],
    promiseList:Array.isArray(b.promiseList)?structuredClone(b.promiseList):[],
    docVersion:Number.isSafeInteger(b.docVersion)?b.docVersion:0
  });
}

function normalizeUdhaari(u,errors,warnings){
  if(!u||typeof u!=='object'||typeof u.id!=='string'||!u.id.trim()){
    errors.push('UDHAARI_MISSING_ID');
    return null;
  }
  const id=u.id.trim();
  try{
    const amountPaise=legacyRupeesToPaise(u.amount ?? 0,`${id}.amount`);
    const paidPaise=u.paidAmount!==undefined&&u.paidAmount!==null
      ?legacyRupeesToPaise(u.paidAmount,`${id}.paidAmount`)
      :(u.status==='paid'?amountPaise:0n);
    if(amountPaise<0n||paidPaise<0n)errors.push(`NEGATIVE_UDHAARI:${id}`);
    if(paidPaise>amountPaise)errors.push(`UDHAARI_OVERPAID:${id}`);
    const remainingPaise=u.status==='converted'?0n:amountPaise-paidPaise;
    const givenYm=isYm(u.givenYm)?u.givenYm:(typeof u.givenDate==='string'&&u.givenDate.length>=7?u.givenDate.slice(0,7):'');
    if(!givenYm)warnings.push(`UDHAARI_MISSING_YM:${id}`);
    return Object.freeze({
      legacyId:id,name:String(u.name ?? ''),mobile:String(u.mobile ?? ''),
      status:['pending','partial','paid','converted'].includes(u.status)?u.status:'pending',
      isDeleted:Boolean(u.isDeleted),givenDate:String(u.givenDate ?? ''),givenYm,
      amountPaise,paidPaise,remainingPaise,
      convertedToBorrowerId:typeof u.convertedToBorrowerId==='string'?u.convertedToBorrowerId:null,
      payments:Array.isArray(u.payments)?structuredClone(u.payments):[],
      additions:Array.isArray(u.additions)?structuredClone(u.additions):[],
      paymentIds:u.paymentIds&&typeof u.paymentIds==='object'?Object.keys(u.paymentIds).filter(k=>u.paymentIds[k]===true):[]
    });
  }catch(e){
    errors.push(e.message);
    return null;
  }
}

export async function planLegacyMigration(rawImage,{expectedOwnerUid=null}={}){
  if(!rawImage||typeof rawImage!=='object')throw new TypeError('LEGACY_IMAGE');
  if(rawImage.format!==3&&rawImage.partial!==true)throw new Error('LEGACY_IMAGE_FORMAT');
  if(expectedOwnerUid!==null&&rawImage.ownerUid!==expectedOwnerUid)throw new Error('MIGRATION_OWNER_MISMATCH');

  const errors=[],warnings=[];
  const seenBorrowerIds=new Set(),seenUdhaariIds=new Set();
  const borrowers=[],udhaari=[],cashbookEntries=[],closedMonths=[],unclosedArchives=[];

  for(const b of Array.isArray(rawImage.borrowers)?rawImage.borrowers:[]){
    if(b?.id&&seenBorrowerIds.has(b.id))errors.push(`DUPLICATE_BORROWER_ID:${b.id}`);
    if(b?.id)seenBorrowerIds.add(b.id);
    const norm=normalizeBorrower(b,errors,warnings);
    if(norm)borrowers.push(norm);
  }

  for(const u of Array.isArray(rawImage.udhaari)?rawImage.udhaari:[]){
    if(u?.id&&seenUdhaariIds.has(u.id))errors.push(`DUPLICATE_UDHAARI_ID:${u.id}`);
    if(u?.id)seenUdhaariIds.add(u.id);
    const norm=normalizeUdhaari(u,errors,warnings);
    if(norm)udhaari.push(norm);
  }

  const rawCash=Array.isArray(rawImage.cashbook?.entries)?rawImage.cashbook.entries:[];
  for(let i=0;i<rawCash.length;i++){
    const c=rawCash[i];
    if(c?.type!=='in'&&c?.type!=='out'){errors.push(`CASHBOOK_INVALID_TYPE:${i}`);continue;}
    try{
      const amountPaise=legacyRupeesToPaise(c.amount ?? 0,`cashbook[${i}].amount`);
      if(amountPaise<0n)errors.push(`CASHBOOK_NEGATIVE:${i}`);
      const norm=normalizeEventIstDate(c.date,c.ym,warnings,`cashbook[${i}]`);
      cashbookEntries.push(Object.freeze({
        id:String(c.id ?? `cb_mig_${i}`),receiptKey:typeof c.receiptKey==='string'?c.receiptKey:null,
        date:norm.date,ym:norm.ym,type:c.type,amountPaise,
        mode:String(c.mode ?? 'Cash'),note:String(c.note ?? '')
      }));
    }catch(e){errors.push(e.message);}
  }

  for(const st of Array.isArray(rawImage.statements)?rawImage.statements:[]){
    const ym=st?.ym ?? st?.id;
    if(!isYm(ym)){errors.push(`ARCHIVE_INVALID_YM:${String(ym)}`);continue;}
    if(st?.closed===true){
      closedMonths.push(Object.freeze({ym,archivedAt:String(st.archivedAt ?? ''),locked:true,recordCount:Array.isArray(st.records)?st.records.length:0}));
    }else{
      warnings.push(`UNCLOSED_ARCHIVE_SNAPSHOT:${ym}`);
      unclosedArchives.push(Object.freeze({ym,archivedAt:String(st?.archivedAt ?? ''),locked:false,recordCount:Array.isArray(st?.records)?st.records.length:0}));
    }
  }

  const totalPrincipalPaise=borrowers.filter(b=>!b.isDeleted&&b.accountStatus!=='closed').reduce((a,b)=>a+b.currentPrincipalPaise,0n);
  const totalWalletPaise=borrowers.filter(b=>!b.isDeleted).reduce((a,b)=>a+b.walletBalancePaise,0n);
  const totalUdhaariRemainingPaise=udhaari.filter(u=>!u.isDeleted).reduce((a,u)=>a+u.remainingPaise,0n);

  const normalized=Object.freeze({
    ownerUid:typeof rawImage.ownerUid==='string'?rawImage.ownerUid:null,
    partial:Boolean(rawImage.partial),
    borrowers:Object.freeze(borrowers),
    udhaari:Object.freeze(udhaari),
    cashbookEntries:Object.freeze(cashbookEntries),
    closedMonths:Object.freeze(closedMonths),
    unclosedArchives:Object.freeze(unclosedArchives),
    documentsCount:Array.isArray(rawImage.documents)?rawImage.documents.length:0,
    settings:rawImage.settings&&typeof rawImage.settings==='object'?structuredClone(rawImage.settings):null,
    profile:rawImage.profile&&typeof rawImage.profile==='object'?structuredClone(rawImage.profile):null
  });

  const fingerprint=await sha256Hex(JSON.stringify(normalized,(_,v)=>typeof v==='bigint'?v.toString():v));
  const summary=Object.freeze({
    borrowers:borrowers.length,
    closedAccounts:borrowers.filter(b=>b.accountStatus==='closed').length,
    deletedAccounts:borrowers.filter(b=>b.isDeleted).length,
    udhaari:udhaari.length,
    cashbookEntries:cashbookEntries.length,
    documents:normalized.documentsCount,
    closedMonths:closedMonths.length,
    unclosedArchives:unclosedArchives.length,
    totalPrincipalPaise,
    totalWalletPaise,
    totalUdhaariRemainingPaise
  });

  return Object.freeze({
    ok:errors.length===0,
    fingerprint,
    errors:Object.freeze(errors),
    warnings:Object.freeze(warnings),
    summary,
    normalized:errors.length===0?normalized:null
  });
}
